---
title: Thread 与 Handler：换班靠异常，特权靠 CONTROL
description: 处理器的两种操作模式与两个特权级，咱们拿 SysTick 当火警做一次换班实验，亲眼看到硬件压栈八个字、LR 换成 EXC_RETURN 魔数，再把 CONTROL 的特权位与 GDB 的寄存器名单交代清楚。
chapter: 2
order: 7
tags:
  - blue-pill
  - cortex-m3
difficulty: beginner
---

# Thread 与 Handler：换班靠异常，特权靠 CONTROL

[IT 块那一页](./06-it-block)收尾的时候，单步表里的寄存器咱们已经认得差不多了。这一页是本章的最后一页，咱们要办两件事：把编程模型剩下的一对身份认完（操作模式和特权级），再把整个章节的自检做掉。模式这一对咱们在[开机第一张快照](./02-first-snapshot)里早就见过面了，当时咱们在快照里看到的 `mode: "thread"`、`control: "0x00000000"`，两个字段是干嘛的，咱们现在正面说清。

## 两种模式，两个特权级

寄存器之外的身份还剩一对，咱们现在来认它：操作模式和特权级。Thread 是日常的那一班，咱们写的 main 函数、以后的任务代码，跑的就是这一班。Handler 是救火的那一班，异常一进来处理器就切了过去，处理完了再切回来。特权级也分成了两档，特权（privileged）级的代码什么都摸得到，非特权（unprivileged）级的代码连大部分的系统寄存器都碰不得。Armv7-M 架构手册（文档编号 ARM DDI 0403E.e）在 B1.3.1 节把模式跟特权级写成了表格：复位后处理器站的就是 Thread 模式，Handler 模式的入口只有异常，Handler 里的执行永远是特权的<RefLink id="2" preview="ARM DDI 0403E.e, B1.3.1 节 Modes, privilege and stacks：模式与特权级的组合表" />。复位后的落点是 Thread 加特权，这正是开机快照里 mode 和 control 两个字段的来历，咱们把它们画成一张表，方便咱们往后查：

| 模式 | 怎么进去 | 特权级 | 用哪把栈指针 |
| --- | --- | --- | --- |
| Thread | 复位，或异常返回 | 特权或非特权，由 CONTROL 决定 | MSP 或 PSP，由 CONTROL 决定 |
| Handler | 异常进入 | 永远是特权 | 永远是 MSP |

在[寄存器名单那一页](./04-register-roster)里咱们读过 CONTROL 的栈选择位，表里的第三列和第四列它各管一样。两组身份咱们摆在一起看：

```mermaid
flowchart LR
    RST["复位"] --> TH["Thread 模式<br/>日常班"]
    TH -- "异常进来" --> HD["Handler 模式<br/>救火班，永远特权"]
    HD -- "异常返回" --> TH
    TH -- "CONTROL 的特权位" --> PR["特权：什么都摸得到<br/>非特权：系统寄存器碰不得"]
```

## 换班实验：拿 SysTick 当火警

条款读完了，咱们做一次换班实验，亲眼看着处理器从 Thread 切进了 Handler。火警咱们选 SysTick，它的重装值一满就响，用不着碰外设的别的部分。咱们的安排是：把重装值设成 99，处理器的时钟走 100 个周期就响一次。咱们让主程序在 Thread 里空转，把处理函数故意写成了一个死循环，这样快照就拍在 Handler 里了。这段咱们存成 tick.s：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler
    .rept 13
    .word 0
    .endr
    .word SysTick_Handler     /* slot 15: system exception number 15 */

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0xE000E014      /* SysTick RVR */
    movs r1, #99
    str  r1, [r0]             /* reload 99: tick every 100 cycles */
    ldr  r0, =0xE000E018      /* SysTick CVR */
    movs r1, #0
    str  r1, [r0]             /* clear current value */
    ldr  r0, =0xE000E010      /* SysTick CSR */
    movs r1, #7
    str  r1, [r0]             /* ENABLE | TICKINT | CLKSOURCE */
loop:
    nop
    b    loop

    .thumb_func
    .global SysTick_Handler
SysTick_Handler:
    ldr  r9, =0x55AA55AA      /* handler ran: leave a mark in a register */
    ldr  r5, [sp, #24]        /* r5 = the PC hardware stacked for us */
    ldr  r6, [sp, #28]        /* r6 = the xPSR hardware stacked for us */
park:
    b    park                 /* stay in handler mode on purpose */
```

向量表第 15 项排的就是 SysTick，它在系统异常里的编号是 15，跟[一个字里住着三个寄存器](./05-xpsr-and-thumb)里读过的异常号对上了。处理函数里 `ldr r5, [sp, #24]` 和 `ldr r6, [sp, #28]` 是笔者特意加的两行：它们从栈上读数，读出来是什么，等快照贴出来咱们对着看。咱们把它编出来，地址的底子咱们看一眼：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o tick.o tick.s
$ arm-none-eabi-ld -T f103.ld -o tick.elf tick.o
$ arm-none-eabi-objdump -d tick.elf

tick.elf:     file format elf32-littlearm

Disassembly of section .text:

08000040 <Reset_Handler>:
 8000040:	4807      	ldr	r0, [pc, #28]	@ (8000060 <park+0x2>)
 8000042:	2163      	movs	r1, #99	@ 0x63
 8000044:	6001      	str	r1, [r0, #0]
 8000046:	4807      	ldr	r0, [pc, #28]	@ (8000064 <park+0x6>)
 8000048:	2100      	movs	r1, #0
 800004a:	6001      	str	r1, [r0, #0]
 800004c:	4806      	ldr	r0, [pc, #24]	@ (8000068 <park+0xa>)
 800004e:	2107      	movs	r1, #7
 8000050:	6001      	str	r1, [r0, #0]

08000052 <loop>:
 8000052:	bf00      	nop
 8000054:	e7fd      	b.n	8000052 <loop>

08000056 <SysTick_Handler>:
 8000056:	f8df 9014 	ldr.w	r9, [pc, #20]	@ (800006c <park+0xe>)
 800005a:	9d06      	ldr	r5, [sp, #24]
 800005c:	9e07      	ldr	r6, [sp, #28]

0800005e <park>:
 800005e:	e7fe      	b.n	800005e <park>
 8000060:	e000e014 	.word	0xe000e014
 8000064:	e000e018 	.word	0xe000e018
 8000068:	e000e010 	.word	0xe000e010
 800006c:	55aa55aa 	.word	0x55aa55aa
```

主循环就是 loop 标号上的 nop 加一条跳回自己的 b，地址 `0x08000052`，待会儿咱们要拿别的数跟它对。链接用的还是[放慢二十倍看那一页](./03-single-step)的八行极简链接脚本 f103.ld。咱们跑起来：

```console
$ /home/charliechen/micro-forge/build/micro-forge run tick.elf \
    --max-steps 1000 --snapshot-json tick_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → tick_snap.json
$ jq '.cpu | {mode, pc, lr, sp, msp, xpsr, r5: .regs.r5, r6: .regs.r6, r9: .regs.r9}' \
    tick_snap.json
{
  "mode": "handler",
  "pc": "0x0800005e",
  "lr": "0xfffffff9",
  "sp": "0x20004fe0",
  "msp": "0x20004fe0",
  "xpsr": "0x01000000",
  "r5": "0x08000052",
  "r6": "0x01000000",
  "r9": "0x55aa55aa"
}
```

咱们把快照逐条读。`mode` 变成了 `handler`，火警真响过了。`pc` 指的是 `0x0800005e`，对着上面的反汇编看，就是处理函数末尾那个原地转圈的 b park。`lr` 指的是 `0xfffffff9`，这个值太大了，装不下 Flash 里的任何地址。它的名字叫 EXC_RETURN，是硬件塞进 LR 的一个魔数，意思说的是回 Thread 模式、从 MSP 上恢复现场。PM0056（ST 的 Cortex-M3 编程手册，Rev 7）在 2.3.7 节给了完整的取值表，另外两个常用值咱们也记下：`0xfffffffd` 回 Thread 模式、用的是 PSP，`0xfffffff1` 回的是上一层 Handler<RefLink id="2" preview="PM0056 Rev 7, 2.3.7 节，Table 17：EXC_RETURN 的取值与含义" />。处理函数里一条照常的 bx lr 就能借它回去，咱们这里是故意不回，好让咱们的快照拍在 Handler 里。

咱们再看 `sp` 的值 `0x20004fe0`，它比栈顶 `0x20005000` 低了正好 32 字节（八个字）。八个字是硬件在咱们还没进门之前压的。PM0056 在讲异常进入的地方写明了，进异常时处理器自动把被打断现场的一批寄存器存进栈里，组成的结构叫栈帧，里面装的是 R0 到 R3、R12、返回地址、PSR 和 LR<RefLink id="3" preview="PM0056 Rev 7, 2.3.7 节 Exception entry：硬件压栈八个字" />。处理函数看到的 SP 已经站在它们上面了。

r5 和 r6 就是从硬件压下的八个字里捞出来的。`ldr r5, [sp, #24]` 读到了 `0x08000052`，反汇编里正是主循环 loop 标号上的 nop，硬件替咱们记下了打断时正要执行哪条指令。`ldr r6, [sp, #28]` 读到了 `0x01000000`，那是被打断那一刻的 xPSR。r9 的 `0x55aa55aa` 是笔者自己留的记号，证明处理函数真的跑过。

哪八个寄存器恰好被压了栈、为什么选中的是它们、EXC_RETURN 的每一位都是什么意思，后面的异常与中断章节咱们逐字看。现象咱们已经亲眼看到了，一共三件事：进异常以后硬件搬了八个字，LR 换成了魔数，Handler 模式下的 SP 强制用 MSP。快照里的 `sp` 与 `msp` 相等，说的就是 Handler 模式下的 SP 强制走主栈，[寄存器名单那一页](./04-register-roster)读过的条款在这儿对上了。

### 顺手验一把 IPSR

[一个字里住着三个寄存器](./05-xpsr-and-thumb)里咱们记过一笔，模拟器没建模 IPSR 的读数。这个实验正好在这里补上：咱们在处理函数里再加一行 `mrs r7, ipsr`，重新编出的固件叫 tick_ipsr.elf，真跑的答案是：

```console
$ /home/charliechen/micro-forge/build/micro-forge run tick_ipsr.elf \
    --max-steps 1000 --snapshot-json tick_ipsr.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → tick_ipsr.json
$ jq '.cpu | {mode, r7: .regs.r7}' tick_ipsr.json
{
  "mode": "handler",
  "r7": "0x00000000"
}
```

`mode` 说咱们确实在 Handler 里，可 IPSR 读出来的是 0，真芯片上这里读到的应该是 15（SysTick 的异常号）。这就是前面那本册子上的一行：模拟器没实现 IPSR 的读数，好在 `mode` 字段单独把模式报了出来，实的虚的咱们都记下了。

## 特权级：CONTROL 的 bit0

特权级咱们在模拟器里验不了，能做的就是把条款说清楚。CONTROL 的 bit0 管的就是它，Arm 的架构手册在 B1.4.4 节叫它 nPRIV，写 1 就成了非特权，PM0056 的 Table 10 叫它 TPL（Thread mode privilege level），0 是特权的意思、1 是非特权<RefLink id="2" preview="ARM DDI 0403E.e, B1.4.4 节：bit[0] nPRIV 定义 Thread 模式特权级" /><RefLink id="1" preview="PM0056 Rev 7, Table 10：同一位叫 TPL" />。写 1 之后发生的事，PM0056 列得很具体：非特权的软件只能用一部分 MSR 和 MRS，CPS 指令用不了，系统定时器、NVIC 和系统控制块都摸不着了，对内存和外设的访问也可能受限<RefLink id="1" preview="PM0056 Rev 7, 2.1.1 节：非特权软件的访问限制清单" />。

降下去的路有一条，升回来的路呢？PM0056 也写明了，只有特权软件才能写 CONTROL 改 Thread 模式的特权级。非特权的软件想请人办事，唯一的通道是 SVC 指令发起的异常，它发起的就是一个管理调用，把控制权交给特权级的代码，办完了再回来<RefLink id="1" preview="PM0056 Rev 7, 2.1.1 节：只有特权软件能写 CONTROL，非特权软件走 SVC" />。操作系统的系统调用走的就是同一条通道，由非特权代码触发一个异常、换特权级的代码办事。笔者见过不少 RTOS 这么安排：把用户任务压到非特权的一侧跑，出了事的任务就闯不了系统的祸，靠的就是这个位。

模拟器的脾气咱们也得记进册子：它把这个位存进了快照，访问的检查没有建模，咱们把 control 写成 1 它也不拦。这个位咱们在真芯片上一旦写下去，Thread 模式里的代码自己就写不回来了。裸机的代码从头到尾待在特权 Thread 里，咱们到后面的 RTOS 章节之前不会再为特权级操心。但要是自己写启动代码时手滑把这个位写成了 1，系统寄存器从此就摸不着了，剩下的路只有复位重来。

真板上的读数咱们还没看过，咱们把模板留在这儿：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，接上了 ST-Link 再用调试器停进处理函数）。
要观察什么：咱们把 tick.elf 的思路搬到真板上，让 SysTick 的火警把程序带进 Handler，然后请调试器把 LR、SP 和 MSP 的读数报给咱们。
预期现象：咱们应当看到 LR 装的是 `0xfffffff9` 这类 EXC_RETURN 魔数，SP 与 MSP 相等、比 20 KB SRAM 顶端低了 32 字节，跟咱们模拟器快照里的字段对得上。
手册依据：咱们对照的是 PM0056 Rev 7 第 2.3.7 节（异常进入时硬件压栈八个字、LR 装入 EXC_RETURN）。
记录：这行写的是预期，咱们还没在开发板上看过读数。
:::

## GDB 的 info registers：寄存器要连上活的处理器才看得到

到这一页为止咱们一直拿快照当眼睛，还有一件更老牌的仪器没上场：GDB。黄金模板那一章里咱们用 GDB 离线问过符号地址，这次咱们把 `info registers` 也离线试试：

```console
$ arm-none-eabi-gdb -batch /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    -ex "info registers"
Python Exception <class 'ImportError'>: cannot import name 'INTENSITY_BOLD' from '_gdb' (unknown location)
arm-none-eabi-gdb: warning: 
Could not load the Python gdb module from `/usr/share/gdb/python`.
Limited Python support is available from the _gdb module.
Suggest passing --data-directory=/path/to/gdb/data-directory.
The program has no registers now.
```

开头那串 Python 告警是本机 gdb 的老毛病，黄金模板那一章里第一次跑 GDB 的那一页认过它。真正要读的是末尾一句：`The program has no registers now.`，ELF 文件里住的是代码和数据，没有寄存器的房间。寄存器的住处在硅片里，或者像咱们这一章这样，住进了模拟器里。离线的 GDB 答得出地址（那是符号表里的静态信息），值却是答不出的。

咱们想看值，就得连上活的处理器。真板上的观察咱们标预期：按环境搭建站里讲调试的页面的办法接好 ST-Link，F5（VS Code 里启动调试的那个键）起了会话、`info registers` 一敲，咱们这一章认过的名字会排着队出来。r0 到 r12 的通用寄存器都在，sp、lr、pc 的位置也在名单上。xpsr、msp、psp、control 这些特殊的寄存器，也排在名单的后面。它们跟咱们的 JSON 快照是同一份家当，只是换了一双眼睛。咱们在 VS Code 里单步一行代码，寄存器的面板跟着跳，就是咱们单步表的现场版。得等咱们把板子接上才能看到读数，笔者此刻给的是预期，没跑过的就不说成跑过。

模拟器这一层的等价物，就是咱们这一章用熟的 `--snapshot-json`。micro-forge 还有一个 Qt 写的仪表盘，咱们能点着单步按钮看寄存器逐条跳，喜欢图形界面的朋友可以到 [micro-forge 的仓库](https://github.com/Awesome-Embedded-Learning-Studio/micro-forge)翻构建办法，咱们课程正文统一走命令行，贴出来的东西才对得上。

## 合上文档，自检一下

本章到这儿就讲完了。咱们合上文档、不查资料，各自把下面的问题答一遍：

- 上电后 SP 和 PC 的初值各从哪来？对着咱们这块 20 KB SRAM 的板子，说得出具体的数吗？
- R13 底下的两把指针叫什么？谁现在在用，谁要等到哪一章才上场？
- xPSR 的 `0x81000000` 从高位往低位数，哪几位举着旗、举的是什么旗？
- `0x080001d5` 末位的 1 标记什么？本章咱们在哪些地方反复见到奇数地址？
- 复位后处理器站在哪个模式、哪个特权级？进 Handler 时硬件替咱们做了哪三件事？

然后咱们动两次手。头一件：把 tour.s 里 `cmp r2, #8` 的 8 改成 9，再重跑出二十张快照的单步表，在纸上预言 r4、r5 和第 5 步的 xpsr 会怎么变、再对答案。第二件：把 tick.s 的重装值 99 改成 999，咱们用 `--max-steps` 从小到大试，找出第一次进 Handler 的步数、跟重装值对个数。哪一问答不上来的话，翻回本章相应的页面再读一遍就好，每一问都翻得回具体的页面。

::: tip 三层验证
- 🖥 电脑：IT 块、奇数函数指针、向量表那几段反汇编，咱们用 arm-none-eabi 工具链在开发电脑上真跑，贴的是真输出。
- 🔬 模拟器：本章主验证层。开机快照、二十张快照的单步表、PSP 分身、SysTick 换班，咱们全在 micro-forge 里真跑，快照即证据。
- 🔌 真板：info registers 的完整名单、F5 单步看寄存器跳，等咱们把板子接上亲手看。
:::

---

处理器本体的第一章收工。咱们把这颗内核摊给软件的家当点了名：十六个寄存器各就各位，xPSR 一个字装下了三个视图，Thumb-2 的混合编码和奇数地址咱们也核对过了，两种模式也换了一班。r0 传参的分工本章还没讲，处理器站后面讲调用约定的汇编那一篇会接上。单步表里也还埋着几个没回答的问题：PC 的步子是 2 字节还是 4 字节，CPU 自己是怎么抢在前头分辨的？跳转的代价为什么高，IT 块省的到底是什么？读指令里的 PC，为什么读到的永远不是当前指令的地址？下一章咱们顺着取指令的路往处理器深处走，看流水线是怎么转的。咱们下一章见。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.1.1 Processor mode and privilege levels for software execution, Table 10"
    quotes="In Thread mode, the CONTROL register controls whether software execution is privileged or unprivileged. In Handler mode, software execution is always privileged. || Only privileged software can write to the CONTROL register to change the privilege level for software execution in Thread mode. Unprivileged software can use the SVC instruction to make a supervisor call to transfer control to privileged software. || Bit 0 TPL: Thread mode privilege level. 0: Privileged, 1: Unprivileged."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2014"
    chapter="B1.3.1 Modes, privilege and stacks, B1.4.4 The special-purpose CONTROL register"
    quotes="Thread mode is entered on reset, and can be entered as a result of an exception return. Handler mode is entered as a result of an exception. || Execution in Handler mode is always privileged. Execution in Thread mode can be privileged or unprivileged. || nPRIV, bit[0]: Defines the execution privilege in Thread mode."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.3.7 Exception entry and return, Table 17"
    quotes="The structure of eight data words is referred as stack frame. The stack frame contains: R0-R3, R12, Return address, PSR, LR. || EXC_RETURN is the value loaded into the LR on exception entry. || 0b1101: Return to Thread mode, exception return gets state from PSP, execution uses PSP after return."
  />
</ReferenceCard>