---
title: LR 的末位与写缓冲
description: bx、blx 这类跳转读地址末位的 bit0 装进 T 位，bl 写 LR 时为什么把末位强制置 1，末位为 0 会触发什么异常，以及 M3 顺序执行的流水线靠一个一入口的写缓冲让写内存看起来只要一拍。
chapter: 2
order: 4
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# LR 的末位与写缓冲

[上一页](./03-branch-cost)咱们把跳转的罚拍数算清了，收尾时留了一个尾巴：bx、blx 这类跳转把目标写进 PC，bl 还把返回地址写进 LR，而 LR 的末位总是带着一个 1。这个 1 是谁写上去的、硬件拿它干什么用，这一页咱们正面回答。答完了它，咱们本章还剩最后一问，M3 乱序吗，写内存怎么会看起来只要一拍。您读完这一页，这两问就都有着落了，本章的自检咱们照旧排在末尾。

## LR 的末位 1：指令集状态跟着地址一起走

编程模型那一章咱们数过奇数地址的三次露面，向量表第二个词 `0x080001d5`、黄金模板里 work 的函数指针、blx 写进 LR 的返回地址，当时咱们说末位标记的是指令集，谜底只揭了一半。机制那一层咱们现在补上，看看这个标签是怎么被硬件用掉的。

咱们从一次跳转的内部看起。bx 把寄存器的值装进 PC 的时候，硬件干的不止搬地址这一件事。Armv7-M 架构手册（文档编号 ARM DDI 0403E.e）在 A2.3 节给了 BXWritePC 这段伪代码，咱们原样转述给您：值的 bit0 被装进 EPSR 的 T 位，剥掉 bit0 的地址按半字对齐跳过去<RefLink id="1" preview="ARM DDI 0403E.e, A2.3 Pseudocode details of Arm core registers, BXWritePC()" />。装进 T 位的是 1，后面的指令就按 Thumb 解码。装进 T 位的是 0 呢，手册在 B1.3.3 节写明了后果：EPSR.T 为 0 的时候执行指令，触发的就是 INVSTATE UsageFault，目标处的指令还没跑，程序就当场进异常了<RefLink id="2" preview="ARM DDI 0403E.e, B1.3.3 Execution state" />。

为什么状态要跟着地址一起走？因为译码工位拿到头半个字的时候，咱们得知道该用哪张码表去翻。ARM 家的历史上并排有过两套指令集，同一串字节按两套码表翻出来的是两个意思，所以光有地址不够，还得带上用哪一套的标记。M3 只实现了一张 Thumb 码表，ARM 态在这颗内核上是压根不存在的，所以 bit0 等于 1 是唯一合法的值。bit0 也从来不是真的地址位，手册写明了所有取指必须半字对齐、地址永远是偶数，腾出来的末位正好给它当标签用。

读这个标签的跳转，手册的行话叫 interworking，说的是跨指令集跳转的门道，咱们按白话就叫读标签。哪些指令读标签、哪些是不读的，咱们把名单整理成表：

| 指令 | 对 bit0 的态度 |
| --- | --- |
| bx、blx（寄存器形式） | 读，装进 T 位 |
| ldr 装 PC、pop、ldm 带 PC | 读，装进 T 位 |
| b、b\<cond\>、cbz、cbnz | 不读，目标由立即数偏移算出，没有标签可读 |
| 16 位 add、mov 写 PC | 不读，bit0 被忽略 |

口径上咱们再补一点。32 位的 b.w 跟 16 位的 b 一个脾气，tbb、tbh 咱们也别指望它们读，咱们按查表跳转记它们就行，跳到哪由表项的值算出来。add、mov 想用 32 位的形式写 PC，架构把它定成了无法预测的，咱们别指望它。A4.1.1 节列了会装 T 位的完整名单，表里三行读标签的指令就是照着它抄的。

LR 必须带 1 的答案就在表里。bx lr 走的是回家的路，而 bx 读标签，所以 bl 写 LR 的时候就把标签准备好了。手册在 A7.7.18 节给了 bl 的伪代码，咱们照着念：LR = next_instr_addr<31:1> : '1'，也就是返回地址的末位是强制置 1 的<RefLink id="3" preview="ARM DDI 0403E.e, A7.7.18 BL" />。答案咱们一摆出来，三次露面的谜底就齐了，向量表和函数指针里的末位 1 是人写的，LR 里的末位 1 是 bl 自己写的。

咱们上模拟器对个数。blmark.s 的正文只有五行，向量表就不贴了：

```asm
Reset_Handler:
    movs r0, #3
    bl   work
park:
    b    park
work:
    adds r0, #1
    bx   lr
```

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o blmark.o blmark.s
$ arm-none-eabi-ld -T f103.ld -o blmark.elf blmark.o
$ arm-none-eabi-objdump -d blmark.elf

blmark.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	2003      	movs	r0, #3
 800000a:	f000 f801 	bl	8000010 <work>

0800000e <park>:
 800000e:	e7fe      	b.n	8000000e <park>

08000010 <work>:
 8000010:	3001      	adds	r0, #1
 8000012:	4770      	bx	lr
$ /home/charliechen/micro-forge/build/micro-forge run blmark.elf \
    --max-steps 2 --snapshot-json blmark_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → blmark_snap.json
$ jq '.cpu | {pc, lr}' blmark_snap.json
{
  "pc": "0x08000010",
  "lr": "0x0800000e"
}
```

咱们把两边的数对起来。反汇编里的 bl 住在 0x0800000a，它后面紧跟的 park 在 0x0800000e。咱们在纸上对个数，合同说的 LR 该是 0x0800000f，末位是 bl 强制置上的 1，模拟器给的却是 0x0800000e，那个 1 是没写上的。这是模拟器跟合同没对齐的又一处，咱们把它记进前面开的仪器册子，册子里记的就是模拟器跟手册对不上的地方。

另一半咱们也来验一验。目标末位是 0 的时候，手册说真芯片这会儿是要进 INVSTATE UsageFault 的，模拟器拦不拦咱们要看真跑，跑完咱们就知道。evenbx.s 的机关咱们藏在源码里，target 这个标号是故意不标 .thumb_func 的，字面量池里存的就是它的裸地址：

```asm
Reset_Handler:
    ldr  r0, =target       /* no .thumb_func on target: pool word stays even */
    bx   r0                /* interworking branch, bit0 = 0 */
park:
    b    park

target:
    movs r2, #0x5A         /* real chip: INVSTATE UsageFault before this runs */
    b    park
```

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o evenbx.o evenbx.s
$ arm-none-eabi-ld -T f103.ld -o evenbx.elf evenbx.o
$ arm-none-eabi-objdump -d evenbx.elf

evenbx.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	4802      	ldr	r0, [pc, #8]	@ (8000014 <target+0x6>)
 800000a:	4700      	bx	r0

0800000c <park>:
 800000c:	e7fe      	b.n	800000c <park>

0800000e <target>:
 800000e:	225a      	movs	r2, #90	@ 0x5a
 8000010:	e7fc      	b.n	800000c <park>
 8000012:	0000      	.short	0x0000
 8000014:	0800000e 	.word	0x0800000e
$ /home/charliechen/micro-forge/build/micro-forge run evenbx.elf \
    --max-steps 5 --snapshot-json evenbx_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → evenbx_snap.json
$ jq '.cpu | {pc, r0: .regs.r0, r2: .regs.r2}' evenbx_snap.json
{
  "pc": "0x0800000c",
  "r0": "0x0800000e",
  "r2": "0x0000005a"
}
```

咱们把两边对起来读。字面量池 0x0800014 存的是 0x0800000e，末位落了个 0，r0 原样读了进去。咱们把真跑的结果摊开来看，模拟器照样跳了过去，target 里的 movs 老老实实执行了，r2 咱们看见它装上了 0x5a，PC 最后是停在 park 的。合同说的真芯片行为是进 INVSTATE UsageFault，程序得是停在异常里出不来的才对。两半合起来咱们一读，模拟器写 LR 的时候不带标签，验目标的时候也不查标签，两头都是松的，所以偶数的 LR 在模拟器里能顺顺当当回家，真芯片上是当场停机的。编程模型那一章叮嘱过咱们别依赖它兜底，现在咱们把真跑的证据也拿到了，仪器册子咱们又记上两行。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器看异常状态寄存器的读数就行）。
要观察什么：咱们把 bx 的目标末位改成 0 再跳过去，然后读 UsageFault 与 HardFault 的状态寄存器。
预期现象：咱们应当看到 INVSTATE 位置了 1，程序是停在异常里出不来的，target 的第一条是没执行的，理由是手册写明了 EPSR.T 为 0 就触发 INVSTATE UsageFault 的条文。
手册依据：ARM DDI 0403E.e 的 B1.3.3 节，写明了 EPSR.T 为 0 就触发 INVSTATE UsageFault 的条文。
记录：待填的模板，咱们还没在开发板上验证过。
:::

奇数的另一半也一直在场。编程模型那一章 tick 快照里的 EXC_RETURN 是 0xfffffff9，末位同样是带着 1 的，异常返回走的也是这套机关。它在异常里头的分工，到异常与中断那一章咱们再分别看。

## 顺序执行与写缓冲：完工排着队，写数慢半拍

LR 的末位算是彻底交代了，咱们还剩本章的最后一问，M3 乱序吗。咱们答得干脆，答案是不乱的。TRM 给的说法，咱们照着念：这颗内核的执行工位是一条单流水（single pipeline），一拍发射一条、按程序的次序完工<RefLink id="4" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, 1.4 Execution pipeline stages" />。大核身上一次抓一把指令、操作数齐了就乱序开干的引擎，咱们这颗内核没有。可它留了一手小戏法，让写内存的 str 看起来提前完工了。

戏法的台词记在 TRM 的指令时序表里，它写明 `str rx, [ry, #imm]` 是恒 1 拍的。写内存怎么会跟寄存器运算一样快？TRM 在 18.3 节解释了：地址在头一拍生成，写数这件事跟下一条指令的执行同拍进行<RefLink id="5" preview="Cortex-M3 r1p1 TRM, 18.3 Load-store timings" />。也就是说 str 从流水线完工的时候，数据其实还在路上，真正接住它的是写缓冲。TRM 在 14.11 节给咱们写明了，往 D-Code 和 System 总线上的缓冲写，走的是一个一入口的写缓冲，缓冲满了，后续的总线访问就得停下来等它排空<RefLink id="6" preview="Cortex-M3 r1p1 TRM, 14.11 Write buffer" />。咱们在内存系统那一章跟着一条 str 走过一趟总线，写缓冲是咱们路过的头一站，细节在那边看过了，见[一条 str 的总线之旅](../../03-memory/02-bus-matrix/04-journey-of-a-store)。

```mermaid
flowchart LR
    E["执行工位<br/>str 报完工，只用一拍"] --> WB["写缓冲<br/>一入口，货先落这儿"]
    WB --> BUS["D-Code / System 总线<br/>货慢半拍才落地"]
    NEXT["下一条指令<br/>跟写数同拍开工"] -.同时.- E
    WB --> FULL["缓冲满了？"] -- 是 --> STALL["后续访问停下等排空"]
    FULL -- 否 --> BUS
```

所以顺序执行说的是完工的次序，落地的时刻是另一回事。指令是一条一条按次序完工的，写数却被写缓冲往后挪了半拍，活儿报完了、货还在半路上。咱们单看一个地址的读写感觉不到它，可两个动作要在总线上一前一后地发生时，就不能靠感觉了。DMB、DSB 两条屏障指令的职责之一就是等写缓冲排干净了再放行后面的指令，TRM 的时序表注释里也写了它们的拍数，写缓冲里有存货的时候它们就要多等<RefLink id="7" preview="Cortex-M3 r1p1 TRM, Table 18-1 note g" />。屏障什么时候必须上，咱们照手册给的判据判断就行，因为手册写明了 DMB、DSB 得等写缓冲排空，原文咱们在参考卡里能查到。真到哪个外设场景咱们拿不准了，咱们就回头对着这段手册算。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读 DWT 的周期计数器读数就行）。
要观察什么：咱们编一段连着往外设写数的循环，数每条 str 摊到的周期，然后咱们把屏障插进去再数一次。
预期现象：没有屏障时咱们量下来 str 接近一拍，写缓冲里的货让 DMB 多等，具体几拍要真板说了算，理由咱们引手册的话，写数是跟下一条指令同拍进行的。
手册依据：ARM DDI 0337E 的 18.3 节与 14.11 节，str 恒 1 拍、写走一入口的写缓冲。
记录：待填的模板，咱们还没在开发板上验证过。
:::

模拟器在写缓冲这一层同样是看不见的，它眼里的一条 str 就是一拍，跟它数 cycles 的口径正好一致，上一页咱们已经真跑对证过它数的是步数。写缓冲咱们就看到这儿，流水线这一章的活儿也就全干完了。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题。咱们这一章四页走下来，下面每一问都能翻回具体的那一页：

- 流水线满队时为什么一拍完工一条？除法、多寄存器加载这类多拍的指令，会让谁停下来？（第一页）
- 头半个字的哪几位决定指令宽度？三种 32 位的取值各是什么，0xE000 开头的 b 为什么反而是 16 位？（第一页）
- 指令读 PC 读到的是什么？字面量加载在此基础上还多做一步什么？模拟器里 `mov r0, pc` 读到的是什么、差在哪？（第二页）
- 一条没跳的条件分支、一条跳了的 b、一条跳了的 bx，TRM 给的周期数各是多少？P 拍花在哪了？（第三页）
- 哪些指令读 bit0 装进 T 位、哪些不读？LR 的末位 1 是谁写进去的，为什么必须带？（这一页）
- M3 乱序吗？写缓冲制造的假象是什么，缓冲满了会怎样？（这一页）

然后咱们动三次手。头一件是咱们把 walk.s 里的 `movs r0, #1` 换成 `add.w r0, r1, #2`，在纸上画一遍新的边界表，咱们重编重跑判宽程序再对答案。第二件是咱们把 pcrd.s 两条字面量加载的偏移各改一改，#8 改成 #4、#0 改成 #4 都是行的，在纸上重算 r2、r3 的预言再跑。第三件是咱们给 evenbx.s 的 target 补上 .thumb_func，然后咱们重跑一遍，等末位的 1 回来，看看模拟器是不是一切照旧的。哪一问答不上来的话，咱们就翻回相应的那一页再读一遍。

::: tip 三层验证
- 🖥 电脑：判宽规则咱们在开发电脑上用本机 gcc 写的程序真验过，走出的十六步跟 objdump 认的十六步逐行一致，黄金固件的 962 条指令零错报。
- 🔬 模拟器：本章的主验证层。PC 读数的单步表、cycles 的核对、bl 的 LR、偶数目标的 bx，咱们全在 micro-forge 里真跑，快照即证据。模拟器看不见的时序层，以及它写 LR 不带标签、验目标不查标签这两处松的地方，咱们也真跑证明了。
- 🔌 真板：跳转的 P 拍、IT 折叠的零拍、写缓冲的半拍、INVSTATE 的当场停机，这些咱们留了实验槽位，得拿板子配 DWT 周期计数器才能实测，调试系统那一章开工。
:::

---

处理器本体流水线这一章到这就收工了。四个悬念都有了着落，宽度看的是头半个字的高五位，读 PC 多出的 4 是合同写死的取指提前量，跳转付的是作废重取的 P 拍，LR 的末位 1 则从机关讲成了机制，bl 往返回地址里装上它、bx 回家时读走它，咱们这一章都真跑看过了。写内存的快是写缓冲垫出来的，M3 本身是没有乱走的。下一章咱们把流水线上跑的指令逐条认清，ARM 汇编那一章讲的是指令清单和寻址方式，桶形移位器的课排在那里，编程模型那一章欠下的 r0 传参分工，调用约定那一章会把 r0 该放什么、谁负责保存讲清。咱们到那一章要学的手艺是读得懂反汇编、写得出小函数的。咱们下一章见。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="A2.3 Pseudocode details of Arm core registers, BXWritePC()"
    quotes="EPSR.T = address&lt;0&gt;; // if EPSR.T == 0, a UsageFault('Invalid State') is taken on the next instruction || BranchTo(address&lt;31:1&gt;:'0');"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.3.3 Execution state"
    quotes="The following instructions cause EPSR.T to be set to bit[0] of the value loaded to the PC: A BLX or BX, An LDR to the PC, A POP or LDM that includes the PC. || Attempting to execute an instruction while EPSR.T == 0 results in an INVSTATE UsageFault. || All instruction fetches must be halfword-aligned."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="A7.7.18 BL"
    quotes="next_instr_addr = PC; || LR = next_instr_addr&lt;31:1&gt; : '1'; || BranchWritePC(PC + imm32);"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.4 Execution pipeline stages"
    quotes="Ex: Instruction execute, single pipeline with multi-cycle stalls, LSU address/data pipelining to AHB interface, multiply/divide, and ALU with branch result."
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="18.3 Load-store timings"
    quotes="STR Rx,[Ry,#imm] is always one cycle. This is because the address generation is performed in the initial cycle, and the data store is performed at the same time as the next instruction is executing."
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="14.11 Write buffer"
    quotes="To prevent bus wait cycles from stalling the processor during data stores, buffered stores to the DCode and System buses go through a one-entry write buffer. If the write buffer is full, subsequent accesses to the bus stall until the write buffer has drained. || DMB and DSB instructions wait for the write buffer to drain before completing."
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 18-1 Instruction timings, note g"
    quotes="DMB and DSB take one cycle unless data is pending in the write buffer or LSU."
  />
</ReferenceCard>
