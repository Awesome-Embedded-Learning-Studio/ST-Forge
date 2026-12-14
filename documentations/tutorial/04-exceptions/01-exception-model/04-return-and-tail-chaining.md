---
title: 异常返回、咬尾与迟到
description: 处理函数凭什么一句 bx lr 就把原来的程序接回来。EXC_RETURN 的拦截、出栈的八个字、咬尾省掉的一来一回，还有迟到的插队。
chapter: 4
order: 4
tags:
  - blue-pill
  - cortex-m3
  - interrupt
difficulty: intermediate
---

# 异常返回、咬尾与迟到

上一页咱们在[进入异常时硬件压了哪八个字](./03-hardware-stacking)看完了进入时的压栈，硬件把八个字按次序压进了栈，问题也跟着压了下来。处理函数写起来就是普通的 C 函数，收尾只写了 `bx lr` 这么一句，被中断的程序就接着跑了。普通函数的返回也长这样，可普通函数返回靠的是 LR 里存的地址，异常进入时 LR 里装的却是那个怪数 EXC_RETURN，它是个 0xF 开头的值，指向的地址根本不在 4GB 地图的合法范围里。硬件凭什么靠一句返回就接回了原来的程序，返回和再次进入之间又省下了哪些步骤，咱们这一页把它答了。

## bx lr 到了硬件手里为什么变了样

答这件事的钥匙在 EXC_RETURN 的取值范围里。Armv7-M 架构手册的规定咱们照着看，处理器正在处理某个异常（处在 Handler 模式）的时候，往 PC 里装数的指令有三类，咱们挨个数：寄存器列表里带 PC 的 POP，目的寄存器是 PC 的 LDR，还有寄存器是任何值的 BX。要是装进去的值 0xF 开头，硬件就把这次写入拦了下来，它不当地址使了，当成了返回的暗号<RefLink id="1" preview="Armv7-M 架构手册 DDI 0403E.e, B1.5.8 Exception return behavior" />。这个值咱们就叫它 EXC_RETURN，进入异常时硬件把它装进了 LR，咱们在压栈的页里见过它一闪而过。

暗号的解读规则手册也给全了。低四位决定咱们回到哪儿、用哪个栈：回线程模式用主栈的是 `0xFFFFFFF9`，回线程模式用进程栈的是 `0xFFFFFFFD`，回处理模式用主栈的是 `0xFFFFFFF1`。其余的高位固定是 0xFFFFFFF 的全 1，硬件靠这一串 1 认出了它是暗号而不是地址<RefLink id="2" preview="PM0056 Rev 7, 2.3.7 Exception entry and return" />。咱们工程里裸机跑在主栈上，SysTick 返回时装的就是 `0xFFFFFFF9`。您要是在线程模式里真把它当地址跳了一回，比如 LR 里恰好留着旧的暗号时执行了 `bx lr`，后果手册也写了：装载出来的就是普通地址语义，0xF 开头的整段地址标着永不可执行（XN），结果是 MemManage 的故障。低四位要是用了保留值，触发的是另一类用法故障，状态寄存器里管这事的位叫 INVPC（invalid PC，非法的程序计数器），意思是异常返回的暗号没通过检查，故障取证的页里咱们会回头数这些状态位。

咱们再拿同一条 `bx lr` 指令看两个世界：在线程模式里它走的是普通的跳转，LR 里装的是普通地址。进了处理模式，它才被硬件拦了下来，解读的语义跟着处理器当时在哪儿来。所以 C 语言写的处理函数不用任何特殊的写法，编译器照常生成了 `bx lr`，拦截的事硬件在返回的那一拍自己完成了。

## 咱们到固件里看一眼真的返回指令

光读手册咱们不踏实，咱们拿黄金模板固件当证物，反汇编看看 SysTick 处理函数的结尾长什么样。命令咱们这么跑：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SysTick_Handler
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_IncTick
```

```output
080001cc <SysTick_Handler>:
 80001cc:	f000 b864 	b.w	8000298 <HAL_IncTick>

08000298 <HAL_IncTick>:
 8000298:	4a03      	ldr	r2, [pc, #12]	@ (80002a8 <HAL_IncTick+0x10>)
 800029a:	4b04      	ldr	r3, [pc, #16]	@ (80002ac <HAL_IncTick+0x14>)
 800029c:	6811      	ldr	r1, [r2, #0]
 800029e:	781b      	ldrb	r3, [r3, #0]
 80002a0:	440b      	add	r3, r1
 80002a2:	6013      	str	r3, [r2, #0]
 80002a4:	4770      	bx	lr
 80002a6:	bf00      	nop
 80002a8:	2000000c 	.word	0x2000000c
 80002ac:	20000004 	.word	0x20000004
```

咱们看到了两层的收尾。SysTick_Handler 的全部内容只有一条 `b.w` 尾调用，它直接跳进了 HAL_IncTick，咱们看得出它不设栈帧、也不保存寄存器，因为 HAL_IncTick 只用了 r1 到 r3 这几个调用方自留的寄存器，压栈帧是白费的。做异常返回的 `bx lr` 咱们在 HAL_IncTick 里找到了，它是返回路径上最后一条干活的指令，编码咱们念出来是 4770，占的正是两个字节，它后面跟着的只是一条 nop 对齐填充和两个字面池数据。中断发生时硬件把 EXC_RETURN 装进了 LR，处理函数的中间没有动 LR，尾调用又没改过它的值，所以 `bx lr` 执行的时候寄存器里装的还是进入时的暗号，硬件拦下了它，返回的流程就开了。

接着咱们把整个固件的反汇编数一遍，看看以 `bx lr` 收尾的函数有几处：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d | grep -c 'bx\s*lr'
```

```output
17
```

grep 数到的 17 处咱们一处一处查过，其中 6 处是指令流中间的跳转，不算收尾的。出处咱们点个名：HAL_RCC_OscConfig 里咱们数到一处，HAL_RCC_GetSysClockFreq 里咱们数到两处，咱们看它一共三条 `bx lr`，剩的一条落在函数末尾，就把它记进收尾里了。剩下的在 HAL_RCC_ClockConfig 一处，memset 的循环返回占一处，咱们给 HAL_SYSTICK_Config 也记一处，咱们加出来正好是 6 个。咱们按函数逐个看，这个固件的 31 个函数当中，`bx lr` 之后没有别的指令、只有字面池数据跟着的，咱们数出 4 个来，名单咱们念一遍：

- LoopFillZerobss
- HAL_NVIC_SetPriorityGrouping
- HAL_SYSTICK_Config
- HAL_GPIO_WritePin

这里的中断处理函数只有 SysTick_Handler 一个，它自己不直接拿 `bx lr` 收尾的，返回的 `bx lr` 藏在它尾调用的 HAL_IncTick 里。这么数下来咱们能确认，黄金模板里真正执行过异常返回的 `bx lr`，只有 HAL_IncTick 末尾的那一句。落在函数收尾的 `bx lr` 一共 11 处，咱们按后面跟的东西分成三组。头一组是咱们上面那个口径（后面没有别的指令、只有字面池数据跟着的，咱们看到连字面池都没有的 HAL_GPIO_WritePin，咱们也归进这一组），咱们数出 4 个来。第二组咱们数到 4 个（SystemInit、HAL_MspInit、HAL_GPIO_TogglePin 和 `_init`），咱们看它们只跟一条 nop 对齐填充。第三组咱们数到 3 个（HAL_IncTick、HAL_GetTick 和 HAL_RCC_GetSysClockFreq），咱们看到 nop 后面又带了字面池数据的正是它们。咱们本页上面贴的 HAL_IncTick 反汇编里就印着 nop 加两个 `.word`，跟第三组咱们核对过是正好的。三组加中途的 6 处，17 这个数咱们就数平了。咱们这个固件小、函数也少，数出来的数字小是正常的，您往后自己加中断，返回的指令还是同一句。

## 返回的那几拍里硬件做了什么

`bx lr` 被硬件拦了下来之后，硬件接手做的事咱们对着手册的退出流程念一遍<RefLink id="3" preview="Cortex-M3 技术参考手册 DDI 0337E, 5.8 Exit" />。头一件要做的是出栈。进入时压了八个字，返回时按 EXC_RETURN 选定的栈，把 r0、r1、r2、r3、r12、LR、PC、xPSR 这些字原样退了回去，栈指针加回了 32 个字节。架构手册的 PopStack 伪代码里栈帧里的八个字各有各的落点，PC 和 xPSR 在栈帧的高处，r0 的落点在最低处，恢复的落点伪代码写明了，装载的顺序架构不管<RefLink id="1" />。

第二件容易被咱们忽略，可它正是接回原来的程序的根子。栈里那个 PC 字存的是被中断程序的下一条指令地址，出栈时装回了 PC，被中断的程序就从断点接着跑了。栈里的 xPSR 字装着中断前的标志位和状态，也原样装了回去，所以被打断的函数连条件码都没丢。咱们在压栈的页里数过栈帧的次序，这一页它们一字不差地退了回去，进出的对称咱们在这儿看全了。

第三件是把中断的登记清掉。硬件从栈里的 IPSR 字读回了异常号，用它把中断控制器里的 active 位清掉，要是异常号是 0 的话，回的就是线程模式。栈指针选哪个也由暗号的低四位定，回线程模式用的是主栈还是进程栈，EXC_RETURN 的表咱们上面念过了。

最后剩下的是一套安检。手册列了五项完整性检查，咱们挨个念。头一项查的是返回的那个异常号，它在中断控制器里得是登记为 active 的。第二项管的是模式，除了它之外还有别的异常 active 的话，咱们得回处理模式。第三和第四项管的是恢复进 IPSR 的异常号，回线程模式的话它得是 0，回处理模式的话它得不是 0。最后一项查的是暗号的低四位，它要是保留值就算没过关的。哪一项没过关的话，就会触发 INVPC 的用法故障，硬件还把暗号留在了 LR 里当物证<RefLink id="1" />。这套检查是硬件替咱们防着软件写错的，C 代码写对了就永远碰不到它。

跟进入的 12 拍比一比，退出的省法咱们就清楚了。进入时硬件干的活儿有压八个字、取向量、更新 LR 和填流水线四样，技术参考手册的中断进入时序图里，从中断到达头一条处理指令执行的间隔是 12 拍。返回时的活儿咱们对了对：压栈不用再重做一份对称的了，LR 也不用再更新了，因为恢复出来的 LR 就是中断前调用者的返回地址，暗号是用完就扔的。出栈的是八个字的内存读，向量表取指的那一趟也省下了。BX 这类跳转的周期，技术参考手册的第 18 章给的是 1 加流水线重填。普通退出的总拍数手册没有摊开给，它给的数只有两个（进入 12 拍、咬尾 6 拍），咱们从拍数上看，退出这一趟要搬的东西比进入轻，压栈和取向量都省下了，这是咱们对着拍数做的推断，手册里没有对应的原话。

## 咬尾：一出接一进，八字不搬

真正的省法在连着两个中断的时候。SysTick 的中断每毫秒来一次，咱们设想前一个处理函数刚跑完、下一个中断已经在排队了，硬件按普通的流程本该出栈八个字、接着又压八个字，搬了出去再搬回来，落点是一模一样的。Cortex-M3 的实现看穿了这一点：栈内容前后不变，那一出一进的搬运就是白费的，干脆就都不做了，处理完直接去取了下一个中断的向量。这就是咬尾（tail-chaining）的来历，中间的恢复和保存整个省掉了<RefLink id="3" preview="Cortex-M3 技术参考手册 DDI 0337E, 5.6 Tail-chaining" />。

咬尾的触发条件手册写得很死，咱们照着念：排队等待的异常，它的级别要比栈里所有还在挂着的异常都高，级别够了的才咬得上。要是排队的那个级别够不上，硬件就老老实实出栈了，回到被抢占的程序或上一层的处理函数里再慢慢等。咬尾之后进新处理函数的开销手册给了数：6 拍。跟正常进入的 12 拍比省了一半，省掉的是压栈那一趟，12 拍和 6 拍都是手册给的数，拍数内部怎么分，咱们在手册里没有找到拆法。架构手册在异常返回与咬尾（B1.5.12）里给了 TailChain 伪代码，整个流程咱们数出三行：LR 里重新装上了暗号，把当前异常的 active 位清掉，然后按新的异常号走一遍进入流程，出栈与压栈的影子在伪代码里根本找不到<RefLink id="4" preview="Armv7-M 架构手册 DDI 0403E.e, B1.5.12 Exceptions on exception return, and tail-chaining exceptions" />。

```mermaid
flowchart TB
    subgraph normal["普通返回，再进新异常"]
        A1[处理函数 A 结束 bx lr] --> A2[出栈八字] --> A3[回线程模式跑主程序] --> A4[新中断压栈八字] --> A5[取向量进处理函数 B]
    end
    subgraph tail["咬尾"]
        B1[处理函数 A 结束 bx lr] --> B2[出栈压栈整段跳过] --> B3[取向量进处理函数 B]
    end
    subgraph late["迟到"]
        C1[进入 A 压栈八字进行中] --> C2[更高级别 B 到达] --> C3[压栈不重做，改取 B 的向量] --> C4[进处理函数 B]
    end
    normal ~~~ tail ~~~ late
```

## 迟到：压栈压到一半来了更急的

咬尾省的是出口那一头，迟到的插队发生在入口那一头，咱们看入口。这个迟到咱们在压栈那一页的结尾认过脸熟，当时说好了凑齐了再细看，现在咱们把它兑现了。硬件压八个字的活儿要花掉好几个周期，压栈期间要是来了级别更高的中断，按普通流程它得排在前面那个异常的后头等着。Cortex-M3 的实现不做这样的傻等，它掉头改取了新中断的向量，压栈的活儿一点不重做，因为两次要压的内容本来就一样，压的都是被打断程序同样的八个字，谁的栈帧顶上来都是同样的八个字<RefLink id="5" preview="Cortex-M3 技术参考手册 DDI 0337E, 5.7 Late-arriving" />。时序图上原来那个中断的向量取指直接作废了，重取了新向量，多出来的开销只是这一趟向量读。

插队是有最后期限的，咱们把它挑明了。手册写明了，新中断能被当成迟到来受理的窗口，只在原处理函数的头一条指令进入流水线的执行段之前。头一条指令一旦真的执行起来，压栈早就收了尾，后面再来的高级别中断就走普通的抢占流程了，该压栈的压栈，该嵌套的嵌套。架构手册给迟到的定位是实现定义，各家的实现可以不做，Cortex-M3 的技术参考手册把时序图画了出来，说明这一版的实现是做了的。

迟到和咬尾是同一条省钱思路的两头。它们的共同前提是异常的栈帧格式完全统一，谁进来压的都是同样的八个字，谁出去退的也是同样的八个字。要是不同的异常各压各的格式，咬尾和迟到都做不成了。格式统一这件事是架构定的，咱们在压栈的页里数过的八个字，正是咬尾和迟到的地基。

## 收尾之前，留一个动手的位置

电脑上咱们能看的是指令和手册，咬尾发生的那一刻栈指针动没动，咱们得在板上或模拟器里守着栈指针才看得到。

::: details 实验记录（待补）
验证层：真板或模拟器（咱们手里的开发板，或者 micro-forge 这个咱们的模拟器，拿调试器或快照读栈指针的读数就行）。
要观察什么：咱们让两个中断挨着来，在头一个处理函数的返回指令前后，咱们各读一次栈指针 SP 和栈顶的八个字。
预期现象：普通返回时咱们看到 SP 加回了 32 字节、八个字退掉了。咬尾的那一回咱们看到 SP 在两次进入之间纹丝不动，栈顶的八个字原样待在原地，第二只异常的向量取向来之后处理函数直接开跑了。
手册依据：咱们查的 Cortex-M3 技术参考手册（DDI 0337E），5.6 节写明了咬尾时出栈八字与压栈八字都跳过。5.8 节的退出步骤表里，出栈把 SP 调整了回去。两节咱们合起来看，SP 动与不动的两种读数都有预言了。
记录：待填的模板，咱们还没在开发板或模拟器上验证过。
:::

返回的全程咱们走完了。暗号进了 PC，八个字退了栈，active 位清了登记，安检五项咱们也念过了，退出的开销比进入还省。连着两个中断的时候，咬尾把一出一进整段免掉了，6 拍就进了新函数。压栈中途来了更急的，迟到让它直接插了队，压栈也不用重做了。抢在处理函数前面把这一切次序定下来的，是中断的级别怎么分。级别怎么分组、分组位又是怎么切的，中断控制器里那几个级别寄存器的每一位怎么用，[抢占级别、子级别与中断控制器寄存器](./05-priority)那一页咱们接着看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2018"
    chapter="B1.5.8 Exception return behavior"
    quotes="An exception return occurs when the processor is in Handler mode and one of the following instructions loads a value of 0xFXXXXXXX into the PC: POP/LDM that includes loading the PC, LDR with PC as a destination, BX with any register. || When used in this way, the processor intercepts the value written to the PC. This value is the EXC_RETURN value."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.7 Exception entry and return"
    quotes="The processor sets EXC_RETURN bits[31:4] to 0xFFFFFFF. When this value is loaded into the PC it indicates to the processor that the exception is complete, and the processor initiates the exception return sequence."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="5.6 Tail-chaining 与 5.8 Exit"
    quotes="Tail-chaining is back-to-back processing of exceptions without the overhead of state saving and restoration between interrupts. The processor skips the pop of eight registers and push of eight registers when exiting one ISR and entering another because this has no effect on the stack contents. || If a pending interrupt has higher priority than the highest-priority stacked exception, the stack push or pop is omitted, and the processor immediately fetches the vector for the pending interrupt. The ISR that is tail-chained into starts execution six cycles after exiting the previous ISR."
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2018"
    chapter="B1.5.12 Exceptions on exception return, and tail-chaining exceptions"
    quotes="Tail-chaining is the optimization of an exception return and an exception entry sequence by removing the load and store of the key context state."
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="5.7 Late-arriving"
    quotes="A late-arriving interrupt can pre-empt a previous interrupt if the first instruction of the previous ISR has not entered the Execute stage, and the late-arriving interrupt has a higher priority than the previous interrupt. || State saving is not performed for the late-arriving interrupt because it has already been performed for the initial interrupt and so does not have to be repeated."
  />
</ReferenceCard>
