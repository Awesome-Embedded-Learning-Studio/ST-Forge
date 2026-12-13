---
title: 放慢二十倍看：一张单步表里寄存器逐条动起来
description: 一段十九步的小汇编从复位演到收工，模拟器每跑一步拍一张快照，二十张快照拼成单步表，寄存器和标志位逐条在您眼前动起来。
chapter: 2
order: 3
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 放慢二十倍看：一张单步表里寄存器逐条动起来

[上一页](./02-first-snapshot)把复位那一刻拍成了一张静像，SP 和 PC 的数咱们都对过了。静像能回答的只是复位之后处理器站在哪，可寄存器组的脾气要动起来才看得清。这一页咱们自己写一段小汇编，从复位到收工正好走了十九步，每一步都给它安排了一个教学动作。然后让模拟器从复位重跑了二十次，咱们每次限定好步数、拍下快照，拼成的二十张快照就是单步表，寄存器逐条怎么动，咱们把表摊在您眼前慢慢读。

## 搭戏台：一段十九步的小汇编

这段汇编咱们存在 tour.s 里。咱们手里这段没有 main，HAL 咱们也没用上，能跑的家当就是一张向量表加一个 Reset_Handler，每条指令旁边都用注释写明它演的是哪一出：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000          /* 0: initial SP, top of 20K SRAM */
    .word Reset_Handler       /* 1: reset vector, Thumb bit from .thumb_func */
    .rept 13
    .word 0                   /* 2..14: NMI .. reserved, all park at 0 */
    .endr
    .word 0                   /* 15: SysTick, unused in this tour */

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    movs r0, #5               /* r0 = 5 */
    movs r1, #3               /* r1 = 3 */
    adds r2, r0, r1           /* r2 = 8, flags: none raised */
    subs r3, r1, r0           /* r3 = -2, N flag raised */
    cmp  r2, #8               /* 8 - 8 = 0, Z and C raised */
    mrs  r6, apsr             /* r6 = 0x60000000, flags readable as data */
    ite  eq                   /* IT block: then=eq, else=ne */
    moveq r4, #0x44           /* executed, Z=1 */
    movne r5, #0x55           /* skipped, r5 stays 0 */
    push {r0, r1, r2}         /* SP: 0x20005000 -> 0x20004ff4 */
    movs r0, #0               /* clobber the three */
    movs r1, #0
    movs r2, #0
    pop  {r0, r1, r2}         /* restored, SP back to 0x20005000 */
    movs r0, #10
    ldr  r3, =work            /* r3 = work | 1, Thumb bit travels with the pointer */
    blx  r3                   /* LR = return addr | 1, PC = work */
park:
    b    park                 /* wait here */

    .thumb_func
work:
    adds r0, r0, #1           /* r0 = 11 */
    bx   lr                   /* back to park */
```

向量表的写法跟启动文件是一个路数，咱们照着抄就行。第 0 项放的是栈顶，第 1 项放的是复位入口，中间的十三项用 `.rept` 停在 0，因为这一趟旅程里没有它们的戏份。被 `.thumb_func` 标过的符号，汇编器把它们存进表里的时候，会自动带上末位的那个 1，上一页咱们读向量表头两个词时见过的就是这个 1。程序的戏咱们按五幕排：头四条指令做纯算术，接着 `mrs` 把标志位当数据读了出来，然后 `ite eq` 接手了条件执行这一段，压栈清零弹栈又来了一遍，最后 `blx` 跳去 work 转了一圈回来，停在 park 原地转圈。

链接脚本咱们用八行的极简版，存成咱们的 f103.ld：

```ld
MEMORY {
    FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 64K
    SRAM (rwx)  : ORIGIN = 0x20000000, LENGTH = 20K
}
SECTIONS {
    .isr_vector : { KEEP(*(.isr_vector)) } > FLASH
    .text       : { *(.text*) *(.rodata*) } > FLASH
}
```

地址跟黄金模板那一章（咱们建项目模板的那一章）用的是同一套，Flash 是从 0x08000000 起的，SRAM 是从 0x20000000 起的。落位的道理，内存映射那一章会带着咱们把手算走到底，[F103 在地图上的落位](../../03-memory/01-memory-map/02-f103-on-the-map)算的就是这几个数。编译链接的活就两条命令，汇编的活归 arm-none-eabi-as，链接的活归 arm-none-eabi-ld。笔者的工作目录是 /tmp/p11，您自己跑的话路径随意换：

```console
$ cd /tmp/p11
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o tour.o tour.s
$ arm-none-eabi-ld -T f103.ld -o tour.elf tour.o
$ arm-none-eabi-objdump -d tour.elf

tour.elf:     file format elf32-littlearm

Disassembly of section .text:

08000040 <Reset_Handler>:
 8000040:	2005      	movs	r0, #5
 8000042:	2103      	movs	r1, #3
 8000044:	1842      	adds	r2, r0, r1
 8000046:	1a0b      	subs	r3, r1, r0
 8000048:	2a08      	cmp	r2, #8
 800004a:	f3ef 8600 	mrs	r6, CPSR
 800004e:	bf0c      	ite	eq
 8000050:	2444      	moveq	r4, #68	@ 0x44
 8000052:	2555      	movne	r5, #85	@ 0x55
 8000054:	b407      	push	{r0, r1, r2}
 8000056:	2000      	movs	r0, #0
 8000058:	2100      	movs	r1, #0
 800005a:	2200      	movs	r2, #0
 800005c:	bc07      	pop	{r0, r1, r2}
 800005e:	200a      	movs	r0, #10
 8000060:	4b02      	ldr	r3, [pc, #8]	@ (800006c <work+0x6>)
 8000062:	4798      	blx	r3

08000064 <park>:
 8000064:	e7fe      	b.n	8000064 <park>

08000066 <work>:
 8000066:	3001      	adds	r0, #1
 8000068:	4770      	bx	lr
 800006a:	0000      	.short	0x0000
 800006c:	08000067 	.word	0x08000067
```

有一处 objdump 的旧习惯咱们得认下，它把 `mrs r6, apsr` 印成了 `mrs r6, CPSR`。咱们看编码，`f3ef 8600` 这串编码在两代芯片上是一样的。跑 Linux 这类操作系统的应用处理器（Cortex-A 那一档）上，它读的是 CPSR，那是程序状态寄存器的老名字，M 系列这里它读的就是 APSR 的标志位，咱们源码里写的 apsr 才是这颗内核真正认的名字。末尾那个 `.word 0x08000067` 您该眼熟，它就是咱们认过的字面量池，专门给 `ldr r3, =work` 存的常数。池子的取数门道，汇编那一篇里专门讲字面量池的那一页会正面讲，这里咱们不重摊。

## 二十张快照拼一张表

做法还是上一页说过的老一套：咱们从复位重新起跑，`--max-steps` 限定了条数，`--snapshot-json` 拍下了一张快照。咱们跑个循环，让步数从 0 一路数到了 19，jq 替咱们把每张快照里关心的几列抠出来排成一行。每轮开头两遍的状态行二十轮下来会刷屏，咱们把它们丢掉只留表：

```console
$ for n in $(seq 0 19)
  do
    /home/charliechen/micro-forge/build/micro-forge run tour.elf \
        --max-steps $n --snapshot-json snap$n.json 2>/dev/null
    jq -r --argjson n $n '[$n, .cpu.pc, .cpu.xpsr, .cpu.regs.r0, .cpu.regs.r3,
        .cpu.regs.r4, .cpu.regs.r5, .cpu.regs.r6, .cpu.sp, .cpu.lr] | @tsv' \
        snap$n.json
  done
0	0x08000040	0x01000000	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
1	0x08000042	0x01000000	0x00000005	0x00000000	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
2	0x08000044	0x01000000	0x00000005	0x00000000	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
3	0x08000046	0x01000000	0x00000005	0x00000000	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
4	0x08000048	0x81000000	0x00000005	0xfffffffe	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
5	0x0800004a	0x61000000	0x00000005	0xfffffffe	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
6	0x0800004e	0x61000000	0x00000005	0xfffffffe	0x00000000	0x00000000	0x60000000	0x20005000	0xffffffff
7	0x08000050	0x61000000	0x00000005	0xfffffffe	0x00000000	0x00000000	0x60000000	0x20005000	0xffffffff
8	0x08000052	0x21000000	0x00000005	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20005000	0xffffffff
9	0x08000054	0x21000000	0x00000005	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20005000	0xffffffff
10	0x08000056	0x21000000	0x00000005	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20004ff4	0xffffffff
11	0x08000058	0x61000000	0x00000000	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20004ff4	0xffffffff
12	0x0800005a	0x61000000	0x00000000	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20004ff4	0xffffffff
13	0x0800005c	0x61000000	0x00000000	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20004ff4	0xffffffff
14	0x0800005e	0x61000000	0x00000005	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20005000	0xffffffff
15	0x08000060	0x21000000	0x0000000a	0xfffffffe	0x00000044	0x00000000	0x60000000	0x20005000	0xffffffff
16	0x08000062	0x21000000	0x0000000a	0x08000067	0x00000044	0x00000000	0x60000000	0x20005000	0xffffffff
17	0x08000066	0x21000000	0x0000000a	0x08000067	0x00000044	0x00000000	0x60000000	0x20005000	0x08000065
18	0x08000068	0x01000000	0x0000000b	0x08000067	0x00000044	0x00000000	0x60000000	0x20005000	0x08000065
19	0x08000064	0x01000000	0x0000000b	0x08000067	0x00000044	0x00000000	0x60000000	0x20005000	0x08000065
```

这一页贴的输出都是真跑出来的，表里每个数咱们逐段对下去。

## 顺着表走：五幕戏一幕一幕读

咱们顺着表走。表的列从左到右数，依次排的是步数、pc、xpsr，再往后的几列是 r0、r3、r4、r5、r6，收尾的两列装的是 sp 和 lr。r1 和 r2 跟 r0 演的是同一出戏，笔者没给它们单开列，省得咱们看表时挤成一团。

头四步演的是纯算术。第 1 步装进 r0 的是 5，第 2 步装进 r1 的是 3，第 3 步 `adds` 把 8 放进了 r2，第 4 步 `subs` 算的是 3 减 5，结果是负 2，r3 里就成了 `0xfffffffe`，这是 32 位补码写下负数的模样。算术的同时 xpsr 列跟着变了，咱们看它一路走，第 3 步之后的值是 `0x01000000`，第 4 步就跳到了 `0x81000000`，第 5 步又变成了 `0x61000000`。标志位是运算指令顺手设的，所以这个字里住着谁、每一位举的是什么旗，xPSR 一节咱们逐位读，这一页咱们看着它动就够了。

PC 这一列藏着指令宽度的秘密。大多数步子 PC 前进的幅度是 2 字节，因为多数指令用的是 16 位编码。您看第 5 步到第 6 步，PC 从 `0x0800004a` 跳到了 `0x0800004e`，一步走了 4 字节，因为 `mrs` 用的是 32 位编码。这就是 Thumb-2 的混合宽度，手册明说了 16 位和 32 位指令可以自由混编<RefLink id="1" preview="ARM DDI 0403E.e, A4.1 About the instruction set" />，反汇编里咱们也能直接数出来：多数指令的编码一栏是四个十六进制位，`mrs` 那行写的是八个。那 CPU 自己怎么分辨下一条是 2 字节还是 4 字节，它看的是头半个字的最高几位，这件事的答案住在取指令的路上，流水线那一章咱们细讲。

第 6 步的 r6 变成了 `0x60000000`，这是 `mrs r6, apsr` 的功劳。手册里 `mrs` 的本职就是这样的，条件标志平时是由数据处理指令顺手设的，您想显式读它们，走的就是 mrs 指令<RefLink id="2" preview="ARM DDI 0403E.e, A4.5 Status register access instructions" />。r6 里装的正是 Z 加 C 两个标志本身，所以标志位除了左右条件跳转，还能当普通的数据搬。您往后看到第 18 步，xpsr 列回到了 `0x01000000`，那是 work 里 `adds r0, #1` 算出的 11 非零，N、Z、C 又按新的运算结果重写了一遍，咱们看到的是同一个机制在反复上岗。

咱们看到 R8 到 R12 这排高寄存器全程都没有戏份。它们是高位的寄存器，16 位的编码大多够不着它们，手册的说法就是多数 16 位指令只够得着 R0 到 R7 的八个低寄存器，够高寄存器的 16 位指令只有少数几条<RefLink id="1" />。咱们这段小汇编里没有用到够得着高寄存器的指令，所以它们一直在观众席坐着。等处理器本体的汇编那一篇读 32 位编码指令时，咱们再正式认识它们。

咱们看第 7 到第 9 步，r4 变了、r5 没变、PC 一步没停。这是 IT 块的条件执行在工作，`ite eq` 排的班是相等走 `moveq`、不等走 `movne`，cmp 判了相等，所以 `moveq` 执行了，装进 r4 的是 `0x00000044`，`movne` 被取到了、译码了、然后没执行，于是 r5 还是原来的 0，PC 照常往前走了。执行了的 `moveq` 本身也是一条 movs，它也照常设了标志，r4 装的 0x44 非零，Z 就被它清了下去，表里 xpsr 从 `0x61000000` 掉到了 `0x21000000`。没执行的 `movne` 连标志都不碰，`0x21000000` 原样传给了后面的 push。这套机制的完整门道，IT 块一节里咱们专门讲。

第 10 到第 14 步咱们看 SP 列。`push {r0, r1, r2}` 把 SP 从 `0x20005000` 压到了 `0x20004ff4`，低了 12 字节，正好是三个寄存器的大小。接着咱们用三条 movs 把 r0、r1、r2 全清零，`pop` 又把它们原样取了回来，SP 也回到了 `0x20005000`。清零用的还是 movs，第 11 步 Z 又被它举了回来，表里的 xpsr 回到了 `0x61000000`。栈就是一个存进去、能原样拿回来的暂存抽屉，函数调用时的保存现场、恢复现场全靠它，R13 的正式工作就是时刻指着栈顶。不过 SP 只是两个栈指针里的一个，另一个什么时候上场、各管哪些场合，下一页咱们接手。

第 15 到第 19 步讲的是调用与返回。`ldr r3, =work` 执行完了，之后 r3 里装的是 `0x08000067`，可 work 的地址是 `0x08000066`，末位多了个 1。轮到 `blx r3` 执行的时候，两件事同时发生了，PC 跳到了 work（表里第 17 步 PC 变成了 `0x08000066`），LR 装上了 `0x08000065`，也就是 park 的地址 0x08000064 再或上 1。整趟跳转咱们画成图：

```mermaid
flowchart LR
    A["blx r3<br/>r3 = 0x08000067"] -->|"PC 跳去 work<br/>LR = 0x08000065"| B["work<br/>adds r0, #1<br/>bx lr"]
    B -->|"借 LR 的路回 park"| C["park<br/>b park<br/>r0 = 11"]
```

奇数函数指针、奇数 LR、向量表第二词的奇数，是同一个机关的三次露面，谜底咱们到 xPSR 与 Thumb 位那一页再揭，咱们在那儿会见到 xPSR 这个字，里头住着的是 APSR、IPSR、EPSR 三个视图。反汇编里的 `ldr r3, [pc, #8]` 那行也藏着一步，指令里读到的 pc 比指令自己的地址多了 4，所以 0x8000060 加 4 再加 8，才正好落在 0x800006c 的字面量池上。pc 读出来为什么不是正在执行的指令的位置，这个为什么和上一段怎么分辨指令宽度走的是同一条取指的路，咱们到流水线那一章一起讲。work 里 `adds r0, #1` 把 r0 从 10 变成了 11，`bx lr` 送咱们回了 park。还有一件事咱们该认，咱们看见 work 拿 r0 当输入也当输出，C 语言的硬件侧面那一章看过的传参约定在这里就是活的，具体的分工留给汇编那一篇讲调用约定的时候正面说全。

十九步演完了，寄存器动起来的样子咱们全看见了。可咱们的表还欠着几个为什么。xpsr 的逐位读法咱们还没给，IT 块的执行规则咱们还没讲，末位那个 1 的来历咱们还没揭。它们各归各的页面，咱们接着往下走，下一页就把寄存器名单和 SP 底下两把指针的底细交代清楚。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="A4.1 About the instruction set"
    quotes="Thumb instructions are either 16-bit or 32-bit, and are aligned on a two-byte boundary. 16-bit and 32-bit instructions can be intermixed freely. || Most 16-bit instructions can only access eight of the general purpose registers, R0-R7. These are known as the low registers."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="A4.5 Status register access instructions"
    quotes="The MRS and MSR instructions move the contents of the Application Program Status Register (APSR) to or from a general-purpose register. || However, you can set the flags explicitly using the MSR instruction, and you can read the current state of the flags explicitly using the MRS instruction."
  />
</ReferenceCard>
