---
title: 进入异常时硬件压了哪八个字
description: 进异常的那一下硬件自动做的三件事、栈帧里八个字的顺序、LR 换成的 EXC_RETURN 各回哪张栈，以及 CCR.STKALIGN 的对齐补法。
chapter: 4
order: 3
tags:
  - blue-pill
  - cortex-m3
  - interrupt
difficulty: intermediate
---

# 进入异常时硬件压了哪八个字

[上一页](./02-vector-table)咱们认完了向量表，每个入口住着谁已经清楚了。可是有一条路咱们只走了一半：中断一来，处理器怎么从您正在跑的程序跳到表里那个入口去？而在跳之前，您程序留在寄存器里的现场谁来管？内存章收尾讲 volatile 的那一页（[内存物理层的收尾](../../03-memory/03-memory-physics/05-volatile-root)）里笔者留过一笔，许诺过这一页要答的问题：“程序被打断时硬件替咱们压了哪八个字”，这一页咱们就把名单、顺序、去处一样一样对着手册数出来。要是只答一句保存了现场，等于一句有用的话都没说，所以笔者不打算这么交差。

咱们得交代一下“字”这个称呼的来历。这儿说的八个字，是八个 32 位的字（word），一个字就是一个寄存器的宽度，压栈就是把寄存器里的值按顺序存进栈里，跟 C 语言里的字符没关系。咱们还沿用 4GB 地图留下的老问法：您读了一个没登记的地址，处理器报了数据访问故障，之后的内部发生了什么，答案咱们从这一页开始铺，因为报故障走的也是异常的路，硬件在门口干的活是同一套。

## 进异常的那一下，硬件替您做了什么

技术参考手册（下文的 TRM，指 Cortex-M3 r1p1 的那本，ARM DDI 0337E）把异常进入的步骤列成了表，咱们照它数，硬件在您程序不知情的这一小会儿里干了不少活：把八个寄存器的值存进当前用的栈，从向量表里读出入口地址，PC 拿它当下一步的去处，再把一个叫 EXC_RETURN 的特殊值写进 LR<RefLink id="1" preview="ARM DDI 0337E, 5.5 Pre-emption（Table 5-4）" />。这几样活是并行的：TRM 明确写了取向量的读可以和压栈同时进行，因为压栈走的是 DCode 总线，取向量走的是 ICode 总线，两条总线各管各的。外设把中断信号拉起来了，到处理函数的第一条指令真正开始执行，TRM 的时序图量出来是 12 个周期<RefLink id="2" preview="ARM DDI 0337E, 5.5.1 Stacking（Figure 5-2）" />。

有一样直觉咱们得纠正。压栈的活是硬件干的，您一行代码都不用写，C 编译器也不掺和您的事。咱们平时写 C 函数，函数开头把要用的寄存器 push 一把，那是编译器安排的软件动作。异常进来时的八下保存是处理器电路自己完成的，所以它快得不像软件干的活，也所以它保存哪几个、存进的是哪张栈，全由架构定死了，软件只有看的份儿。看的方法咱们后面真跑给您看。

## 八个字的名单与座位

压的是哪八个，Armv7-M 架构手册（ARM DDI 0403E.e）B1.5.6 节一句话列全了：硬件存八个 32 位的字，名单是 xPSR、返回地址、LR（R14）和 R12，剩下的四个是 R3、R2、R1 和 R0<RefLink id="3" preview="ARM DDI 0403E.e, B1.5.6 Exception entry behavior" />。座位安排在该节的伪代码里写得最细，咱们把偏移抄成一张表，frameptr 是压栈之后的栈顶：

| 偏移 | 存的值 |
| --- | --- |
| frameptr + 0x00 | R0 |
| frameptr + 0x04 | R1 |
| frameptr + 0x08 | R2 |
| frameptr + 0x0C | R3 |
| frameptr + 0x10 | R12 |
| frameptr + 0x14 | LR |
| frameptr + 0x18 | 返回地址 |
| frameptr + 0x1C | xPSR |

TRM 的 5.5.1 节也画了同一张栈，它给的“压栈顺序”跟表里的座位看着不一样，其实不矛盾。架构手册的伪代码里有一行注释说得直白：架构定的是栈上的位置，不定的是硬件实际写入的次序。咱们读的时候按位置记就行，写进去的次序人家电路爱怎么排怎么排。

栈的方向咱们复习一遍。Armv7-M 用的是满递减栈，硬件压栈的时候把栈指针往下挪，腾出的地方正好装下要保的八个字，所以压完之后 SP 指向栈帧的最低地址，那里装的是 R0。咱们把栈帧画出来：

```mermaid
flowchart TB
    subgraph Frame["异常进来之后的栈帧（满递减，地址向下长）"]
        direction TB
        SP0["原 SP 停在这条边上，它指帧的上边界，对齐时是 frameptr + 0x20"]
        X["xPSR：+0x1C，压栈时的程序状态"]
        RA["返回地址：+0x18，被打断的指令所在处"]
        LR2["LR：+0x14，被打断时链接寄存器的旧值"]
        R12b["R12：+0x10"]
        R3b["R3：+0x0C"]
        R2b["R2：+0x08"]
        R1b["R1：+0x04"]
        R0b["R0：+0x00，SP 现在指这里"]
        SP0 -.- X ~~~ RA ~~~ LR2 ~~~ R12b ~~~ R3b ~~~ R2b ~~~ R1b ~~~ R0b
    end
```

图里有两格值得您多看一眼。返回地址一行存的是被打断的程序回头要去的地址，向量表里给出的则是处理函数的入口，它们是两份不同的去处，咱们别把它们混了。xPSR 一行存的是压栈那一刻的程序状态，N、Z、C、V 这些条件标志都收在它的里面，处理函数要是改了标志位，回去的时候硬件从栈里把它们原样弹回来，您程序里的 `if` 判断不会因为中间插了一场中断就翻了面。

## 名单的来路：对着 AAPCS 数

名单不是随手划的，咱们把它对着 AAPCS（Arm 的过程调用标准，规定的是 C 函数之间怎么传参数、哪些寄存器归谁用）数一遍就清楚了。AAPCS 把 r0 到 r3 定成传参数和传结果用的寄存器，同时还是当草稿纸用的寄存器，r12 是过程内调用之间可以随便用的中转寄存器<RefLink id="4" preview="AAPCS, 6.1.1 Core registers" />。这几家的共同身份是：谁改了它们都不欠调用者的，调用者本来就不能指望它们跨一次函数调用还保住原来的值。

架构手册在 B1.5.6 的伪代码注释里把用意写明白了：栈里的现场是照着 AAPCS 备的，所以异常处理函数可以就是一个普通 AAPCS 函数<RefLink id="3" />。这话落到咱们手里就是一条实惠：写处理函数的时候，r0 到 r3、r12 是硬件替被打断的代码保管的草稿纸，处理函数把它当自己的草稿纸用，写完了也不用还。咱们编一个故意改 r0 的小函数看看编译器怎么对待它：

```bash
cd .dsh/rewrite/scratch/03-hardware-stacking
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -Os -c touch_r0.c -o touch_r0.o
arm-none-eabi-objdump -d touch_r0.o
```

```output
touch_r0.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <bump>:
   0:	3001      	adds	r0, #1
   2:	4770      	bx	lr
```

咱们看输出：r0 进来装的是参数，出去装的是结果，函数改它的值，一行保存的代码都没有。原因就是咱们刚对过的 AAPCS 条款，r0 是调用者操心的事，函数自己不必护着它的值。异常那边是同一套的道理，外头再垫了一层保险，被打断的代码没机会在调用前自己护一遍，硬件就替它压了栈。

对照的另一半是 r4 到 r11。AAPCS 的条款说这几家归被调用方保存，谁改了谁负责还原。咱们把刚才的函数改成动 r4 的版本再编一次：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -Os -c keep_r4.c -o keep_r4.o
arm-none-eabi-objdump -d keep_r4.o
```

```output
keep_r4.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <scale>:
   0:	b510      	push	{r4, lr}
   2:	4604      	mov	r4, r0
   4:	4620      	mov	r0, r4
   6:	3064      	adds	r0, #100	@ 0x64
   8:	bd10      	pop	{r4, pc}
```

编译器看到函数的代码要动 r4，函数开头多了一句 push，结尾多了一句 pop，这笔保护的活是软件出的。咱们把两份反汇编摆在一起，八个字的名单就说圆了：硬件压的恰好是软件平时要靠调用约定豁免的草稿纸，而归被调用方管的 r4 到 r11，硬件压栈的名单里没有它们，轮到处理函数真要用它们的时候，编译器生成的 push/pop 自然会顶上来，架构手册说的就是这个待遇：处理函数可以是个普通的 AAPCS 函数。

黄金模板里的真函数咱们也看一眼。这一步用的 firmware_probe.sh 是仓库里对编好的黄金模板固件跑 binutils 的小脚本，固件里 SysTick 的处理函数是一行跳转，直接进 HAL（ST 固件库）的毫秒计数函数：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SysTick_Handler
```

```output
/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

080001cc <SysTick_Handler>:
 80001cc:	f000 b864 	b.w	8000298 <HAL_IncTick>
```

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_IncTick
```

```output
/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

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

两个函数里咱们连一句 push 都找不着。您数数 HAL_IncTick 用到的寄存器，r1、r2、r3 全在硬件压栈的名单里，压栈这件事门口已经办完了。它收尾的 `bx lr` 也不普通，因为这一路是 `b.w` 直接跳进来的，中间没有人改过 LR 的值，里面装的还是硬件进门时写的那个 EXC_RETURN。`bx lr` 弹出去的这个值，处理器一眼就把它认出来了，认的是 EXC_RETURN，异常返回这就开始了，具体怎么返回、栈帧怎么弹回去，[下一页](./04-return-and-tail-chaining)咱们专门走。

## LR 换了个新值：EXC_RETURN

还有一样东西咱们没展开，LR 被改写了。压栈保存的是 LR 的旧值，它躺在 +0x14 的格子里，这个咱们刚看过。LR 本身换上的就不是一个地址了，硬件塞进去的是一个高 28 位全是 1 的特殊值，它的名字叫 EXC_RETURN。您在普通函数调用里见惯了 LR 装返回地址，这一回换上的 EXC_RETURN 有哪些合法取值，架构手册的表 B1-8 列全了<RefLink id="5" preview="ARM DDI 0403E.e, B1.5.8 Exception return behavior，Table B1-8" />：

| EXC_RETURN | 回到哪 | 回来用哪张栈 |
| --- | --- | --- |
| 0xFFFFFFF1 | Handler 模式 | 主栈 MSP |
| 0xFFFFFFF9 | Thread 模式 | 主栈 MSP |
| 0xFFFFFFFD | Thread 模式 | 进程栈 PSP |

表里跟本页直接相关的有两条。第一条说的是压栈用了哪张栈，硬件进门时看的是您当时所处的模式、CONTROL 里的栈选择位是什么，EXC_RETURN 把这个选择原样地记下来，返回的时候照着它去同一张栈上弹。咱们把黄金模板的源码翻了一遍，翻下来没有人动过 CONTROL 这个寄存器的值，再对 ST 的编程手册 PM0056 的说法，它写了 Thread 模式默认用的是 MSP，照它说的算，咱们手里的栈选择位就是 0，所以多半对应 0xFFFFFFF9。第二条说的是它解释了为什么处理函数结尾一句 `bx lr` 就够了，判断该不该回家的这件事，硬件靠的就是认出这个值。

0xFFFFFFF1 和后两个的差别在它表示回 Handler 模式，也就是异常里再嵌了异常，嵌套的中断回来还要接着跑上一个处理函数，而后两个回的是 Thread 模式，区别只在回来用的是 MSP 还是 PSP。Armv7-M 把这个值域的内存标成了“永不执行”，您要是真拿它当地址跳，就得付出一个异常的代价，所以 EXC_RETURN 只归硬件认，软件只在手动改返回路径的时候才碰它们。

## 对齐的补法：CCR.STKALIGN 与 xPSR 的 bit 9

八个字压下去占的是 32 个字节，可是进异常的那一刻，栈顶未必停在 8 字节的整数倍上，因为异常可能落在任何一条指令的边界上，您程序当时的 SP 在哪儿硬件管不着。咱们去翻调用标准 AAPCS 的条款，翻到的要求是函数入口的栈指针按 8 字节对齐，双精度数和 64 位的 loads 都指着这个对齐用，所以架构给了个补救的开关。

开关装在 CCR 这个配置与控制寄存器（地址 0xE000ED14）身上，它的 bit 9 叫 STKALIGN，置 1 的时候，硬件进异常时把栈指针补到 8 字节的对齐上，缺了几个字节就多腾出一格，然后压下要保的八个字。补没补位这件事咱们把记法讲明白：垫没垫，压进栈的 xPSR 的 bit 9 给咱们记着，返回的时候硬件照着它决定要不要把指针挪回去<RefLink id="6" preview="ARM DDI 0403E.e, B1.5.7 Stack alignment on exception entry" />。

架构手册的图 B1-3 画的就是两种摆法，咱们把两种各数一遍。栈顶对齐的时候，咱们数下来正好是 0x20，补位就用不上了。栈顶不对齐的时候，咱们看见八个字底下垫的是一个保留字，对齐就这么凑够了，栈帧就成了 0x24。垫上的那个保留字，就是 xPSR 的 bit 9 记下来的那件事，既然垫了位，返回时硬件才好把指针挪回原来的地方。

轮到咱们这颗芯片，有个事实咱们值得单独交代。PM0056 把 SCB_CCR 的复位值按家族分了家：STM32F1 系列的复位值是 0x00000000，也就是说 STKALIGN 复位后是 0 的状态，8 字节的对齐没有开，F2 和 L 系列的复位值才是 0x00000200<RefLink id="7" preview="PM0056 Rev 7, 4.4.7 Configuration and control register（SCB_CCR）" />。咱们 F103 上要让异常栈帧保证双字对齐，这就得软件自己来写 bit 9 了。

写的时候位号不用咱们自己发明。CMSIS 是黄金模板依赖里带进来的 ARM 出品的内核底层头文件集合，咱们要的定义就在其中，它住在仓库的 third_party/STM32CubeF1 子模块里，咱们翻到 Drivers/CMSIS/Include/core_cm3.h 就找着了，它的第 491 行给了 `SCB_CCR_STKALIGN_Pos`，它给的值就是 9，咱们写起来就是一句 `SCB->CCR |= SCB_CCR_STKALIGN_Msk`。

要是咱们不开这个位，架构手册也把后果写给咱们看了：栈指针只有 4 字节对齐的保证，要是哪个处理函数里用了需要 8 字节对齐的操作，那就得靠编译器生成的代码自己补对齐。要是有人反过来把这个位从 1 清回了 0，而进异常时栈又真的补过位，手册的原话是返回可能造成系统损坏，因为补没补位的记录存在压进栈的 xPSR 的 bit 9 里，软件却把规则改了，返回时两边就对不上了。

## 进异常的路上再出异常

压栈和取向量的工夫要花十来个周期，这一小段的时间里世界没有暂停，咱们把镜头凑近了看。架构手册 B1.5.11 专门讲了进异常的路上再冒出异常的两种来路<RefLink id="8" preview="ARM DDI 0403E.e, B1.5.11 Exceptions on exception entry" />。一种是级别更高的中断正好在这个当口到了，架构允许它把已经开始的进入序列直接接过去用，因为压下的栈对两场异常是一样的，取向量的活换一个表项重头来就是了，手册管这样的情形叫迟到（late arrival）。TRM 补了一句实操的边界：迟到只在进入序列还没走完的时候有效，等处理函数的第一条指令进了执行段，再来的就按普通抢占的次序排队。另一种是压栈自己出了错，比如栈所在的内存写了写不进去，这就生成一个派生的故障异常，要是派生异常的级别压不过被打断的代码，架构的做法是让它升级成 HardFault。手册在这里只给了规则，没有写明为什么要这样安排。

两种情形咱们在这一页里只认个脸熟，它们跟返回时候的咬尾（tail-chaining）凑成一对省周期的机关，[下一页](./04-return-and-tail-chaining)凑齐了再细看。

## 亲眼看看栈帧里的八个字

栈帧里的八个字，咱们在电脑上把它的位置和来路都核过了，可是异常真来一趟的时候，SP 是怎么换的地方、栈里是怎么多出来的八个字，得在真正的开发板或模拟器上让异常真触发一次才能看到。咱们把观察的办法写在这儿：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上调试器，用断点把处理器停在处理函数的门口）。
要观察什么：咱们把 SysTick 的处理函数开头设一个断点，停下之后咱们读一次 SP，再从 SP 的位置开始按字读出八个。
预期现象：咱们看到的第一个字应该是 R0 在进异常前的值，往上数第 0x14 处是 LR 的旧值，第 0x18 处是被打断的指令所在的地址，末一个字里的条件标志还在老位置上。
手册依据：Armv7-M 架构手册 ARM DDI 0403E.e 的 B1.5.6 节，八个字的偏移在 PushStack 的伪代码里一条条列着。
记录：咱们还没在开发板上验证过，留一份空的模板在里头，等板子接上了咱们填。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="5.5 Pre-emption（Table 5-4）"
    quotes="Push eight registers: Pushes xPSR, PC, r0, r1, r2, r3, r12, and LR on selected stack || Read vector table ... Read on the ICode bus can be done simultaneously with register pushes on the DCode bus"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="5.5.1 Stacking（Figure 5-2）"
    quotes="Figure 5-2 shows that there is a 12-cycle latency from asserting the interrupt to the first instruction of the ISR executing"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.6 Exception entry behavior"
    quotes="When pushing context to the stack, the hardware saves eight 32-bit words, comprising xPSR, ReturnAddress, LR (R14), R12, R3, R2, R1, and R0 || The stacked context supports the Arm Architecture Procedure Calling Standard (AAPCS) || only the stack locations, not the store order, are architected"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Procedure Call Standard for the Arm Architecture (AAPCS)"
    publisher="Arm"
    chapter="6.1.1 Core registers"
    quotes="The first four registers r0-r3 (a1-a4) are used to pass argument values into a subroutine and to return a result value from a function || Register r12 (IP) may be used by a linker as a scratch register between a routine and any subroutine it calls"
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.8 Exception return behavior（Table B1-8）"
    quotes="0xFFFFFFF1: Handler mode, Main || 0xFFFFFFF9: Thread mode, Main || 0xFFFFFFFD: Thread mode, Process"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.7 Stack alignment on exception entry"
    quotes="When the processor pushes the PSR value to the stack it uses bit[9] of the stacked PSR value to indicate whether it realigned the stack || the exception entry sequence ensures that the stack pointer in use before the exception entry has 8-byte alignment"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.7 Configuration and control register（SCB_CCR）"
    quotes="Reset value: 0x0000 0200 (STM32F2 and STM32L series) || Reset value: 0x0000 0000 (STM32F1 series)"
  />
  <ReferenceItem
    id="8"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.11 Exceptions on exception entry"
    quotes="a high priority interrupt that arrives during an exception entry to become active during that exception entry sequence, without causing the entry sequence to repeat || Where an exception entry sequence itself causes a fault ... is known as the derived exception"
  />
</ReferenceCard>
