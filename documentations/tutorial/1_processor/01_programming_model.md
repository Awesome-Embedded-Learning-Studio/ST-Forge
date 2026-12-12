---
title: 寄存器组与编程模型：这颗处理器摊给软件的全部家当
---

# 寄存器组与编程模型：这颗处理器摊给软件的全部家当

黄金模板那一章收工的时候，咱们正站在 Reset_Handler 的门口：GDB 问出了地址，反汇编也读了预告片，可门里头的处理器到底是个什么状态，咱们一眼都还没看着。这一章咱们把门推开。处理器本体的开篇是清点家当：十六个带编号的寄存器、一小撮特殊寄存器、再加上两种操作模式，这些就是处理器摊给软件的全部。处理器里其余的部分——流水线、总线、外设——咱们全都摸不着，能直接摸的只有名单。

清点的家什也换了。黄金模板那一章咱们说好让模拟器当主力，从处理器本体起兑现：用的模拟器叫 micro-forge，它是一颗跑在开发电脑上的 Cortex-M3，加载了 ELF 固件就能跑，还能把 CPU 的状态整份导出成 JSON。这一章贴的每一段输出都是真跑出来的，编译与反汇编用的还是 arm-none-eabi 工具链那套。板子照旧没挂在笔者的机器上，只有真板才能看的观察咱们明说预期，咱们不冒充它跑过。

C 语言的硬件侧面那一章咱们看到过，led_on 的头一个参数走 r0，细节当时留给了处理器本体：寄存器传参的分工，汇编那一篇讲调用约定的时候正面说全。眼下咱们办名单自己的事，把上面点过的人一个个认清。

## 垫一层底：合同叫 ARMv7-M，房子叫 Cortex-M3

咱们得在数寄存器之前分清两个天天混着用的词，不然处理器本体这一路是会读串的。课程总览那一篇把 ST 和 ARM 的分工比成了整车和发动机，现在咱们再往发动机里看一层，里面还套着两码事：一份叫指令集架构的合同，一份叫微架构的施工方案。

指令集架构回答的是软件可以依赖什么。寄存器怎么编号、每条指令的语义、异常进出的路径，全都白纸黑字写进了合同。咱们这颗内核的合同叫 ARMv7-M，名字里的三段各有来历：ARM 是定合同的公司名、v7 是第七版、M 是 Microcontroller，这一路从起草那天起就是写给单片机的。合同的正本叫 ARMv7-M Architecture Reference Manual，咱们课程当教材翻的《Cortex-M3 权威指南》是它的教学消化版，讲内核的章节咱们翻的都是这两本。

微架构回答的是合同具体怎么盖。流水线几级、总线怎么接、分支怎么预测这些施工上的细节，同一份合同也能盖出不同的房子。Cortex-M3 就是 ARMv7-M 的一栋房子。给它加上 DSP 指令条款的 ARMv7E-M，盖出来的房子叫 Cortex-M4。更精简的 ARMv6-M，盖出来的是 Cortex-M0 和 M0+。ST 买下的是 ARM 盖好的房子（内核授权），外面再自己盖外设的楼。所以咱们在处理器本体问的每个为什么，答案都记在合同和它的消化版里，跟 ST 的外设手册无关。

顺着这层关系咱们再认两个老词。经典的冯诺依曼结构里，指令和数据共用的是同一套内存、同一条总线，取指令和取数据就排起了队。哈佛结构就反过来了，指令和数据各走各的存储和通路，两头就能同时干活了。Cortex-M3 是咱们这颗内核的折中：合同层面，它给指令和数据画的是同一张不分家的 4GB 内存地图。到了施工层面，内核侧备了三条总线口，I-Code 专门取指、D-Code 专门取数、System 干剩下的杂活，能并行的就并行。三条总线接到 Flash 和 SRAM 上的走法，内存系统那一章咱们再摊开图细讲。

RISC 这个词咱们也躲不开，ARM 的全名里就带着它，Reduced Instruction Set Computer 说的就是精简指令集计算机，正好是 x86 那类 CISC 的反面。对咱们写底层代码的人来说，它的精神落在一条看得见的纪律上：运算只在寄存器之间做、内存里的数要经 ldr 搬进来、算完了再经 str 送回去，这套纪律的行话叫 load/store 架构。咱们马上要跑的这段程序里，没有一条指令能直接对内存里的数做加法，纪律倒是一次也没破。至于指令定长的老印象，Thumb-2 反而不守——它的指令 16 位和 32 位混着编，待会儿的单步表里咱们能亲眼看 PC 一步走 2 字节、一步走 4 字节。

## 开机第一张快照：SP 和 PC 是硬件从向量表里搬进来的

仪器咱们得认一认。micro-forge 的子命令有三个：run、dump-mem、probe，咱们这门课用得上的只有 run。它带两个天天要用的参数，`--max-steps N` 限定的是最多跑 N 条指令，`--snapshot-json 文件名` 在结束时把 CPU 的状态整份导出成 JSON。导出来的 JSON 咱们交给 jq 读，那是个在命令行里专门筛 JSON 的工具。它没有交互式的单步会话，咱们用的招数是从复位重新起跑、限定条数、拍一张快照。N 条指令之后的快照连拍一串，就成了单步表。

第一张快照咱们拍在 N 等于 0 的地方，也就是一条指令都还没执行的时候。对象就用咱们最熟的黄金模板固件，模拟器跑通过真实的 HAL 固件，跑它是没有问题的：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 0 --snapshot-json step0.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → step0.json
$ jq '.cpu' step0.json
{
  "state": "Running",
  "mode": "thread",
  "pc": "0x080001d4",
  "lr": "0xffffffff",
  "sp": "0x20005000",
  "xpsr": "0x01000000",
  "primask": "0x00000000",
  "basepri": "0x00000000",
  "faultmask": "0x00000000",
  "control": "0x00000000",
  "msp": "0x20005000",
  "psp": "0x00000000",
  "regs": {
    "r0": "0x00000000",
    "r1": "0x00000000",
    "r2": "0x00000000",
    "r3": "0x00000000",
    "r4": "0x00000000",
    "r5": "0x00000000",
    "r6": "0x00000000",
    "r7": "0x00000000",
    "r8": "0x00000000",
    "r9": "0x00000000",
    "r10": "0x00000000",
    "r11": "0x00000000",
    "r12": "0x00000000"
  }
}
```

咱们挨个对数。`pc` 指的是 `0x080001d4`，黄金模板那一章 GDB 问出来的 `Reset_Handler` 地址就是这个数。`sp` 指的是 `0x20005000`，链接脚本里 20 KB SRAM 的末尾，也正是向量表第 0 个词的落点。两个数不是巧合能解释的，是硬件亲手搬的：上电复位后，处理器从 0 地址读出的词装进 SP，从 4 地址读出的词装进 PC，取指令是之后的事了。上一章咱们用 objdump 抠出过头两个词 `00500020` 和 `d5010008`，咱们按小端读回来的数正是 `0x20005000` 和 `0x080001d5`。

第二个词跟快照里的 PC 差了一个末位 1，末位这个 1 是 Thumb 的标记位，硬件装 PC 的时候把它剥掉了（PC 里存的是干净的 `0x080001d4`），位本身的用场，咱们到 Thumb 一节正面讲。`lr` 的值是 `0xffffffff`，复位给它的就是这个值，意思是其实还没人调用过谁，没有回家的路。`control` 的值是 0、`mode` 的值是 thread，它俩的事模式一节再说。`xpsr` 的 `0x01000000` 咱们记下来，到 xPSR 一节咱们再逐位看。

有一处模拟器跟合同不一样的地方，咱们得认下：R0 到 R12 这一排整齐的 0，是模拟器给的干净开局。合同里写的是复位后这十三个寄存器为**未知值**，真芯片上电时它们装的是随机残值。所以谁也不能在启动代码里赌寄存器的初值，要用的时候就得现装，咱们到启动那一章读启动文件时，会看到它从头到尾都是现装现用的，一次都没赌过开局的值。

咱们把名单正式抄下来：十六个 32 位寄存器，十三个是通用的，三个有各自的专职：

| 编号 | 名字 | 干什么 |
| --- | --- | --- |
| R0–R7 | 低寄存器 | 通用，16 位编码顺手就能用 |
| R8–R12 | 高寄存器 | 一样通用，16 位编码大多够不着 |
| R13 | SP | 栈指针，底下藏着 MSP 与 PSP 两把 |
| R14 | LR | 链接寄存器，存函数回家的路 |
| R15 | PC | 程序计数器，指着下一条要取的指令 |

名单之外还有一小撮特殊的寄存器。状态三合一的 xPSR，管栈选择的 CONTROL，咱们在本章里就边走边认。R 编号里没有它们的位置，读写走的路是 mrs、msr 一对指令。管中断屏蔽的 PRIMASK 一家，咱们要等到异常与中断那一章才见它们正面出场。开头说的“全部家当”，指的就是十六个加这一小撮。

咱们放开跑五十万步，看看黄金模板在模拟器里跑起来的样子：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 500000 --snapshot-json gt500k.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → gt500k.json
$ jq '{mode: .cpu.mode, pc: .cpu.pc, sp: .cpu.sp, cycles: .run.cycles,
       systick: .peripherals.systick, clock: .clock}' gt500k.json
{
  "mode": "thread",
  "pc": "0x080002b4",
  "sp": "0x20004fd0",
  "cycles": 500000,
  "systick": {
    "ctrl": "0x00010007",
    "load": "0x0000f9ff",
    "val": "0x000030e2"
  },
  "clock": {
    "sysclk": 64000000,
    "hclk": 64000000,
    "apb1": 32000000,
    "apb2": 64000000
  }
}
$ arm-none-eabi-gdb -batch /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    -ex "info symbol 0x080002b4"
...（本机 gdb 的 Python 告警，黄金模板那一章认过它，略去）...
HAL_GetTick + 4 in section .text
```

咱们对着这串数验收仪器。`load` 的值是 `0x0000f9ff`，十进制的 63999，正是 HAL 给 64 MHz 配 1 毫秒心跳的重装值（64000000 除 1000 减 1），`ctrl` 末尾的 7 是使能加中断加内核时钟，`clock` 报的 64 MHz，说明 SystemClock_Config 真的跑过了。上电时的默认可是 8 MHz。咱们也别放过 `ctrl` 高位的那个 1，它是 COUNTFLAG 的身影、计数器至少绕完过一圈的记号：五十万步对六万四的圈长，绕了七圈多，SysTick 的中断一直在响。PC 停在了 `0x080002b4`，GDB 说它停在 HAL_GetTick 的函数体里，主循环的 `HAL_Delay` 正在数着毫秒等下一次翻转。仪器咱们验收通过了，往后咱们放心拿它当主力。

## 放慢二十倍看：一张单步表里寄存器逐条动起来

开机快照是静的，寄存器组的脾气得动起来才看得清。咱们写一段小汇编，从复位到收工的步数正好是十九，每一步都安排了一个教学动作。源码咱们贴在下面、存在 tour.s 里：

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

向量表的写法跟启动文件是一个路数：第 0 项栈顶、第 1 项复位入口，`.thumb_func` 标过的符号，汇编器存进表里时会自动带上末位的 1。链接脚本咱们用八行的极简版，咱们把它存成 f103.ld：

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

编译链接的活就两条命令，汇编的活归 arm-none-eabi-as，链接的活归 arm-none-eabi-ld。笔者的工作目录是 /tmp/p11，咱们自己跑的话路径随意换：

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

这里有一处 objdump 的旧习惯咱们得认下：它把 `mrs r6, apsr` 印成了 `mrs r6, CPSR`。咱们看编码 `f3ef 8600`：A 系列（跑操作系统那类高性能芯片的一支）的老语境里读的是 CPSR，M 系列里读的就是 APSR 的标志位，同一串编码顶着两代的名字。末尾那个 `.word 0x08000067` 咱们看着眼熟，就是 C 语言的硬件侧面那一章认过的字面量池，给 `ldr r3, =work` 存常数的。

然后咱们看单步表。做法还是咱们说过的老一套：每次重跑、限定条数、拍快照，jq 从每张快照里抠出咱们关心的几列。每轮两遍的状态行，二十轮下来就刷屏了，咱们把它丢掉只留表：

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

咱们顺着表走。列的顺序从左到右是步数、pc、xpsr、r0、r3、r4、r5、r6、sp、lr，r1、r2 跟 r0 演的是同一出戏，笔者没给它们单开列。头四步是纯算术：r0 装的是 5，r1 装的是 3，`adds` 把 8 放进了 r2，`subs` 算的是 3 减 5 等于负 2，r3 里就成了 `0xfffffffe`。算术的同时 xpsr 列跟着变了：第 3 步之后是 `0x01000000`，第 4 步就变成了 `0x81000000`，第 5 步又变 `0x61000000`——标志位是运算指令顺手设的，咱们眼下只看着它动，xPSR 一节咱们再逐位读。

咱们看 PC 这一列，它藏着指令宽度的秘密。大多数步子 PC 前进的幅度是 2 字节，因为多数指令用的是 16 位编码。咱们看第 5 到第 6 步，PC 从 `0x0800004a` 跳到了 `0x0800004e`，一步走了 4 字节，因为 `mrs` 用的是 32 位编码。这就是前面说的 Thumb-2 混合宽度，反汇编里也能直接数出来：多数指令的编码一栏是四个十六进制位，`mrs` 那行写的是八个。CPU 自己怎么分辨下一条是 2 字节还是 4 字节，看的是头半个字的最高几位，这件事咱们留到下一章流水线细讲。

第 6 步的 r6 变成了 `0x60000000`，这是 `mrs r6, apsr` 的功劳：标志位除了左右条件跳转，还能当普通的数据读，r6 里装的就是 Z 加 C 两个标志本身。R8 到 R12 的五位全程没戏份，它们是高位的寄存器，16 位的编码大多够不着，到处理器本体的汇编那一篇读 32 位编码指令时咱们再跟它们见面。

咱们看第 7 到第 9 步，r4 变了、r5 没变、PC 一步没停。这是 IT 块的条件执行在工作，指令被取到了、没执行，门道咱们留到 IT 一节专门讲。执行了的 moveq 本身也是一条 movs，它照常设标志：r4 装的 0x44 非零，Z 就被它清了下去，表里 xpsr 从 `0x61000000` 掉到了 `0x21000000`。没执行的 movne 连标志都不碰，`0x21000000` 原样传给了后面的 push。

第 10 到第 14 步咱们看 SP 列。`push` 把 SP 从 `0x20005000` 压到了 `0x20004ff4`，低了 12 字节正好是三个寄存器。接着咱们把 r0、r1、r2 全清零，又用 `pop` 把它们原样取了回来，SP 也回到了 `0x20005000`。清零用的还是 movs，第 11 步 Z 又被它举了回来（表里回到 `0x61000000`）。栈就是一个存进去、能原样拿回来的暂存抽屉，函数调用时的保存现场、恢复现场全靠它，R13 的正式工作就是时刻指着栈顶。

第 15 到第 19 步讲的是调用与返回。`ldr r3, =work` 之后 r3 是 `0x08000067`——work 的地址是 `0x08000066`，末位多了个 1。轮到 `blx r3` 执行的时候，两件事就同时发生了：PC 跳到 work（表里第 17 步 PC 变 `0x08000066`），LR 装上了 `0x08000065`，也就是 park 的地址再或上 1。奇数函数指针、奇数 LR、向量表第二词的奇数，是同一个机关的三次露面，谜底咱们到 Thumb 一节揭。反汇编里 `ldr r3, [pc, #8]` 那行还站着另一个机关：指令里读到的 pc，比指令自己的地址多了 4——0x8000060 加 4 再加 8，才正好落在 0x800006c 的字面量池上。读 PC 读到的为什么不是当前指令的位置，下一章的流水线给答案。work 里的 `adds r0, #1` 把 r0 从 10 变成了 11，`bx lr` 送咱们回了 park。咱们还该认一件事：work 拿 r0 当输入当输出，C 语言的硬件侧面那一章看过的传参约定在这里就是活的，具体分工留给处理器本体的汇编那一篇。

## R13 的分身术：MSP 与 PSP，一把主栈一把任务栈

咱们再看单步表里动的那把 SP，它其实只是半张牌。R13 的编号底下藏着两把实体指针，一把是主栈指针的 MSP（main SP），另一把是进程栈指针的 PSP（process SP）。当前顶在 R13 上的是哪一把，由 CONTROL 寄存器的 SPSEL 位说了算，复位后它的取值是 0，顶在 R13 上的是 MSP——所以开机快照里 `sp` 和 `msp` 是同一个值 `0x20005000`，而 `psp` 是 `0x00000000`。真芯片上 PSP 复位后的值跟 R0 到 R12 一样是未知，这个 0 也是模拟器给的干净开局、开机前压根没人动过它。

咱们做个切换实验。下面这段咱们存成 psp.s，把 PSP 安到 SRAM 中段一个自选的地址上、再切过去压一次栈：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x20000800      /* r0 = where the process stack will live */
    msr  psp, r0              /* PSP := 0x20000800 */
    movs r1, #2               /* CONTROL.SPSEL = 1: thread mode uses PSP */
    msr  control, r1
    isb                       /* let the SP switch settle, as ARM advises */
    push {r4}                 /* this push now lands on PSP, not MSP */
    mrs  r2, msp              /* r2 = 0x20005000, MSP untouched */
    mrs  r3, psp              /* r3 = 0x200007fc, PSP moved down by 4 */
park:
    b    park
```

两行 `msr` 是主角：把 PSP 的值装好，再把 CONTROL 的 SPSEL 位写成 1，从下一条指令起 Thread 模式就用上 PSP 了。`isb` 是 ARM 建议切换 CONTROL 后做的同步，咱们顺手养成习惯。接着轮到的是 `push {r4}`，指令还是同一条压栈的指令，一个字都没改、落点却换到了另一把指针上。咱们跑起来看：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o psp.o psp.s
$ arm-none-eabi-ld -T f103.ld -o psp.elf psp.o
$ /home/charliechen/micro-forge/build/micro-forge run psp.elf \
    --max-steps 10 --snapshot-json psp_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → psp_snap.json
$ jq '.cpu | {mode, pc, sp, msp, psp, control, r2: .regs.r2, r3: .regs.r3}' psp_snap.json
{
  "mode": "thread",
  "pc": "0x08000022",
  "sp": "0x200007fc",
  "msp": "0x20005000",
  "psp": "0x200007fc",
  "control": "0x00000002",
  "r2": "0x20005000",
  "r3": "0x200007fc"
}
```

咱们对数：`psp` 从 `0x20000800` 走到了 `0x200007fc`，压了一个寄存器低了 4 字节，`sp` 也跟着它走了。`msp` 还是原来的 `0x20005000`、纹丝未动。`control` 变成了 `0x00000002`，SPSEL 位到岗了。r2、r3 是 `mrs` 读回来的两把指针，跟快照对了个整整齐齐。R13 的编号只有一个、指针却有两把，这就是 ARM 文档里说的分组（banked）寄存器。

两把指针各管什么？psp.s 之前的所有代码——黄金模板那盏呼吸灯、刚才的 tour.elf——全在 MSP 上过日子。裸机程序的一根栈从上电用到断电，一把 MSP 就足够了、PSP 没人碰过，开机快照里那个 0 就是它闲着的证据。PSP 是给多任务准备的：到了 RTOS 那一章，每个任务有自己的栈，任务在 Thread 模式里跑、用的是 PSP，内核和异常处理用的还是 MSP，任务栈和系统栈各走各的、谁也压不着谁，切换任务的时候只需要换一把。为什么要这样分、上下文怎么换？那一章咱们逐行看，分身的机制咱们刚亲手切过一遍。

## xPSR：一个 32 位的字里住着三个寄存器

单步表里 xpsr 列一路从 `0x01000000` 走到了 `0x81000000` 又走回来，现在咱们拆这个字。ARMv7-M 把状态位装进了一个 32 位的字里，而三个视图共用它，合称的就是 xPSR：

| 视图 | 全名 | 装什么 | 在字里的位置 |
| --- | --- | --- | --- |
| APSR | 应用程序状态寄存器 | N Z C V 四个标志（还有个用得少的 Q，略过） | bit31 到 bit28 |
| IPSR | 中断程序状态寄存器 | 当前异常号，Thread 模式为 0 | bit8 到 bit0 |
| EPSR | 执行程序状态寄存器 | T 位和 IT 块进度 | bit24 与 bit26、25、15 到 10 |

咱们把表里的数代入，一位一位地看。咱们把它拆成 `0x80000000` 加 `0x01000000`：bit31 举的是 N（negative），第 4 步 `subs` 算出的是负数，N 举起了旗。住在 bit24 的是 T、也就是 Thumb 位，它的值从头到尾都是 1。`0x61000000` 是 `0x40000000` 加 `0x20000000` 加 T：bit30 的 Z（zero）和 bit29 的 C（carry，减法里表示的是没有借位），第 5 步 `cmp r2, #8` 比的是相等，两位一起举了旗。bit28 的 V（overflow，溢出）管的是算术结果超出 32 位有符号数能装下的范围，咱们的表里它一次都没举过旗、用不上它不等于它不在场，后面 lt、ge 这类的有符号比较，靠的就是 N 和 V 的组合来判断。r6 读到的 `0x60000000` 就是把 Z 和 C 当数据捞出来的样子，少了的那个 T，是因为 `mrs apsr` 只读 APSR 的视图，不带 EPSR 的位。

标志位是条件指令的地基。`cmp` 之后的相等不相等、`ite` 之后执行不执行、条件跳转跳不跳，读的全是这几位。咱们写 C 从来不直接碰它们，编译器替咱们安排好了，可读反汇编的时候它们是高频词，认不全就少了一半信息。

IPSR 装的是处理器正在哪一层干活：Thread 模式里读出的是 0，进了异常读到的就是异常号，SysTick 的编号是 15、HardFault 的是 3。咱们想知道此刻是不是在处理中断（有些驱动函数两个场合共用），标准的问法就是 `mrs r0, ipsr` 读一下。EPSR 的 T 位咱们到 Thumb 一节说，IT 进度那几位是跟着 IT 块走的，IT 一节咱们再见。

模拟器的一处脾气咱们试过才知道：micro-forge 的快照里 xpsr 只带标志位和 T 位，IPSR 位是没有建模的。待会儿模式一节咱们进了 Handler 模式后真读一把 IPSR，把它给的答案跟合同对个数。仪器哪条实哪条虚的底细，咱们心里得有本册子。

## 0x080001d5 的末位 1：这颗内核只说 Thumb-2

黄金模板那一章留下的那个 1，咱们现在正面兑现。向量表第二词是 Reset_Handler 的地址或上 1，单步表里 work 的指针是 `0x08000067`，blx 之后 LR 是 `0x08000065`——末位的 1 到底在标记什么？

它标记的是指令集。ARM 家的历史上并排有两种指令集，咱们把老的新的都认一眼：老的 ARM 指令集 32 位定长，晚出的 Thumb 16 位起家，图的是省空间。一颗内核执行到某个地址的时候得知道自己按哪一套解码，约定的办法就是看地址的 bit0：末位 1 按 Thumb 解码，末位 0 走的是 ARM 解码。地址本身从来是偶数对齐的，多出来的 1 就是个随行标签。

Cortex-M3 把这道选择题取消了：它只实现了 Thumb（准确说是 Thumb-2 扩充版），ARM 指令态是没有的，上电就站在了 Thumb 里，EPSR 的 T 位恒为 1，把它关掉的办法也没有。所以凡是往 PC 里装地址的场合，咱们都得让末位带上 1，免得内核误会：向量表项、函数指针、调用指令写进 LR 的返回地址，全都是要带的。咱们回头看开机快照：硬件真把值装进 PC 时会把末位剥掉，PC 是干净的 `0x080001d4`，剥下来的 1 留在原处，留给下一次的跳转用。

咱们在自己的固件里验一遍。刚才 tour.elf 的向量表第二词，咱们按小端读回来：

```console
$ arm-none-eabi-objdump -s -j .isr_vector tour.elf

tour.elf:     file format elf32-littlearm

Contents of section .isr_vector:
 8000000 00500020 41000008 00000000 00000000  .P. A...........
 8000010 00000000 00000000 00000000 00000000  ................
 8000020 00000000 00000000 00000000 00000000  ................
 8000030 00000000 00000000 00000000 00000000  ................
```

表里的第二个词 `41000008`，小端读出的数是 `0x08000041`，Reset_Handler 的住址是 `0x08000040`，末位的 1 是 `.thumb_func` 加的。C 程序员不用操心末位的事，工具链全包了。咱们写一小段 C 验证：一个函数指针数组，把 SysTick_Handler 的地址存进去。

```c
typedef void (*isr_t)(void);

void SysTick_Handler(void) { }

isr_t table[2] = { SysTick_Handler, 0 };
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -Os -c fptr.c -o fptr.o
$ arm-none-eabi-ld -Ttext=0x08000000 -e 0 -o fptr.elf fptr.o
$ arm-none-eabi-objdump -s -j .data fptr.elf

fptr.elf:     file format elf32-littlearm

Contents of section .data:
 8001004 01000008 00000000                    ........
```

咱们把表里的头一个词按小端读回来：`01000008` 是 `0x08000001`，SysTick_Handler 的地址是 `0x08000000`，末位的 1 是链接器看它是 Thumb 函数补上的。表项里存的是带指令集标签的地址——C 语言的硬件侧面那一章埋下的函数指针伏笔，到这里接上了后半截。

末位 1 也有一条要紧的后果。咱们要是手工拼一个函数指针、手滑把末位清成 0 再去调用，真芯片上的下场是 UsageFault（INVSTATE，非法的执行状态），程序当场就停在异常里了。模拟器在这件事上的检查是松的，咱们自己拼地址时尤其别依赖它兜底。再认一个天天见的编译选项 `-mthumb`，它说的就是按 Thumb 编码生成指令，黄金模板的 CMakeLists 从第一天就带着它，现在咱们知道它在选什么了。

Thumb-2 又是什么？它给 16 位 Thumb 加了 32 位编码，两种长度就这么混着编了，单步表里 PC 一步 2 字节、一步 4 字节的样子，就是咱们亲眼看的证据。老 ARM 指令集的每条指令都能带条件后缀，Thumb-2 丢掉了这个语法，把条件执行收编成了 IT 块——正好是下一节的内容。

## IT 块：if 不跳转也能干

咱们回到单步表第 7 到第 9 步。过了 `ite eq`，`moveq r4, #0x44` 执行了（r4 变 `0x00000044`），没执行的 `movne r5, #0x55` 让 r5 保持 0，但 PC 的步子没停，第 9 步照样前进到了 `0x08000054`。指令被取到了、译码了、然后没执行。它占着自己的位置、走自己的流水、就是不产生效果。这就是 IT 块——Thumb-2 的条件执行机制。

IT 指令自己是不干活的，它干的是排班：排的班最多四条指令，按各自的条件后缀决定执行不执行。汇编里的语法长得像套娃：`it eq` 管一条，`itt eq` 管的是两条全真，`ite eq` 管的又是一真一假，条件 eq、ne、lt、ge 这些就是 APSR 标志位的组合，xPSR 一节咱们逐位看的 N Z C V 在这里消费。tour.s 里写的三条，`ite eq` 排的就是相等走第一句、不等走第二句。排班的进度自己也有个住处：块内进行到第几条、各条是真是假，架构上记在 EPSR 的 IT[7:0] 位里，异常打断的时候它随 xPSR 一起被压进了栈、回来接着数。xPSR 一节说再见的就是这几位。

为什么要发明这个？跳转也能干出同样的效果，`cmp` 之后接条件跳转再跳过不要的指令，老程序都是这么写的。但跳转是流水线的麻烦事：顺序取着的指令突然要换地方，前面取好的得作废，这笔代价咱们下一章算清楚。IT 块让短的 if 变成了原地执行或不执行、一步没跳。咱们拿编译器验，写一个再普通不过的 max 函数：

```c
int max(int a, int b) {
    return a < b ? b : a;
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -Os -c it.c -o it.o
$ arm-none-eabi-objdump -d it.o

it.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <max>:
   0:	4288      	cmp	r0, r1
   2:	bfb8      	it	lt
   4:	4608      	movlt	r0, r1
   6:	4770      	bx	lr
```

gcc 一声不吭就用了 IT：比较、`it lt`、小于的时候就把 r1 换进 r0，整个 if 一步没跳就走完了。换成条件跳转的老写法，字节数是省不下几个的，搭进去的是一次真实的跳转，跳转的代价下一章算。C 程序员是全程看不见它的，它藏在编译器的日常产出里，咱们读反汇编时认得就行。咱们要自己写的话，有几条限制得说准：条件跳转 Bcc 是唯一不靠 IT 也能带条件的指令，它进块是可以的，只是它必须排在块内的最后一条，排进去了射程反而从正负 1MB 加长到了正负 16MB。其余的限制名单，ARMv7-M 架构手册和 ST 的 Cortex-M3 编程手册（PM0056）的指令页都列着，用的时候查。

## Thread 与 Handler：换班靠异常，特权靠 CONTROL

寄存器之外咱们还得认编程模型的一对身份：操作模式和特权级。模式咱们来认：Thread 是日常班，跑咱们的 main、跑任务。Handler 是救火的那一班，异常一进来处理器就切过去、处理完了再切回去。特权级也分成了两档，特权（privileged）是什么都能摸的，非特权（unprivileged）连大部分的系统寄存器都碰不得。复位之后的处理器站在 Thread 加特权，开机快照里 `mode: "thread"`、`control: "0x00000000"` 说的就是它。

咱们做一次换班实验。咱们用 SysTick 当火警：重装值设的是 99，处理器的时钟走 100 个周期就响一次。咱们让主程序在 Thread 里空转，处理函数故意写成了一个死循环，停在了 Handler 里不回去，咱们好拍快照：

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

向量表第 15 项排的就是 SysTick，它在系统异常里的编号是 15，跟前面 xPSR 一节说的异常号对上了。处理函数里 `ldr r5, [sp, #24]` 和 `ldr r6, [sp, #28]` 是咱们埋的伏笔：从栈上捞东西，捞的是什么马上见分晓。咱们把它编出来，地址的底子看一眼：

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

主循环就是 `loop` 标号上的 nop 加一条跳回自己的 `b`，地址 `0x08000052`，待会儿咱们要拿别的数跟它对。咱们跑起来：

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

咱们把快照逐条读一遍。`mode` 变成了 `handler`，火警真响过了。`pc` 指的是 `0x0800005e`，对着上面的反汇编就是处理函数末尾那个原地转圈的 `b park`。`lr` 指的是 `0xfffffff9`，这个值太大了，装不下 Flash 里的任何地址。它的名字叫 EXC_RETURN，是硬件塞进 LR 的一个魔数，意思说的是回 Thread 模式、从 MSP 上恢复现场（另外两个常用值：`0xfffffffd` 回 Thread 用 PSP，`0xfffffff1` 回的是上一层 Handler）。处理函数里照常的 `bx lr` 就能借它回去，咱们这里是故意不回。

咱们看 `sp` 的值 `0x20004fe0`，比栈顶 `0x20005000` 低了正好 32 字节、八个字。八个字是硬件在咱们还没进门之前压的：进异常时处理器自动把被打断现场的一批寄存器存到了栈上，处理函数看到的 SP 已经在它们上面了。

r5、r6 就是从八个字里捞出来的。`ldr r5, [sp, #24]` 读到了 `0x08000052`，反汇编里正是主循环 `loop` 标号上的 nop，硬件替咱们记下了“打断时正要执行哪条指令”。`ldr r6, [sp, #28]` 读到了 `0x01000000`，那是被打断那一刻的 xPSR。r9 的 `0x55aa55aa` 是咱们自己留的记号，证明处理函数真的跑过。

哪八个寄存器恰好被压了栈、为什么选中的是它们、EXC_RETURN 的每一位都是什么意思，异常与中断那一章咱们逐字拆。现象咱们已经亲眼看到了：进 Handler，硬件搬了八个字，LR 换成了魔数，SP 换到了 MSP 上。快照里 `sp` 与 `msp` 是相等的，说的是 Handler 模式下 SP 强制用 MSP、PSP 原地不动。

IPSR 的实验也在这里做了。咱们在处理函数里再加一行 `mrs r7, ipsr`，重新编出的固件叫 tick_ipsr.elf，真跑的答案是：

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

`mode` 说咱们确实在 Handler 里，可 IPSR 读出来的是 0，真芯片上这里读到的应该是 15。这就是 xPSR 一节说的那本册子上的一行：模拟器没实现 IPSR 的读数，好在 `mode` 字段单独把模式报了出来，实的虚的咱们都记下了。

特权级咱们验不了，能做的就是把条款说清楚。CONTROL 的 bit0 叫 nPRIV，写 1 就把 Thread 模式降到了非特权，大多数系统寄存器从此就摸不得了，CONTROL 自己也写不回去了。想拿回特权的路只剩一条：走进异常，请特权级的代码代劳，操作系统的系统调用走的就是同一通道，由非特权代码触发一个异常、换特权级的代码办事。

RTOS 把用户任务压到了非特权上跑，出事的任务闯不了系统的祸，靠的就是这个位。模拟器把这个位存进了快照，访问的检查没有建模，咱们把 control 写成 1 它也不拦。真芯片上这个位咱们一旦写下去，Thread 模式里自己就写不回来了。

裸机的代码从头到尾待在特权 Thread 里，咱们到 RTOS 那一章之前不会再为特权级操心。但要是自己写启动代码时手滑把这个位写成了 1，系统寄存器从此就摸不着了，只能复位重来了。

## GDB 的 info registers：寄存器要连上活的处理器才看得到

到这里为止咱们一直拿快照当眼睛，还有一件更老牌的仪器没上场：GDB。上一章咱们用 GDB 离线问过符号地址，那这次咱们把 `info registers` 也离线试试：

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

开头那串 Python 告警是本机 gdb 的老毛病，咱们在黄金模板那一章认过。真正要读的是末尾一句：`The program has no registers now.`——ELF 文件里住着代码和数据，没有寄存器的房间。寄存器的住处在硅片里，或者像咱们这一章，住进了模拟器里。离线的 GDB 答得出地址（那是符号表里的静态信息），值却是答不出的。

咱们想看值，就得连上活的处理器。真板上的观察咱们标预期：按环境篇调试一篇的办法接好 ST-Link，F5 起了会话、`info registers` 一敲，咱们这一章认过的名字会排着队出来：r0 到 r12、sp、lr、pc，加上 xpsr、msp、psp、control 这些特殊的寄存器。它们跟咱们的 JSON 快照是同一份家当，只是换了一双眼睛。咱们在 VS Code 里单步一行代码，寄存器的面板跟着跳，就是咱们单步表的现场版。得等咱们把板子接上才能兑现，笔者此刻给的是预期，不是跑过的结果。

在模拟器这一层咱们手里的等价物就是这一章用熟的 `--snapshot-json`。micro-forge 还有一个 Qt 写的仪表盘，咱们能点着单步按钮看寄存器逐条跳，喜欢图形界面的朋友可以到 [micro-forge 的仓库](https://github.com/Awesome-Embedded-Learning-Studio/micro-forge)翻构建办法，咱们课程正文统一走命令行，贴出来的东西才对得上。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题：

- 上电后 SP 和 PC 的初值各从哪来？对着咱们这块 20 KB SRAM 的板子，说得出具体的数吗？
- R13 底下的两把指针叫什么？谁现在在用，谁要等到哪一章才上场？
- xPSR 的 `0x81000000` 从高位往低位数，哪几位举着旗、举的是什么旗？
- `0x080001d5` 末位的 1 标记什么？本节咱们在哪些地方反复见到奇数地址？
- 复位后处理器站在哪个模式、哪个特权级？进 Handler 时硬件替咱们做了哪三件事？

然后咱们动两次手。头一件：把 tour.s 里 `cmp r2, #8` 的 8 改成 9，再重跑出二十步的单步表，在纸上预言 r4、r5 和第 5 步的 xpsr 会怎么变、再对答案。第二件：把 tick.s 的重装值 99 改成 999，咱们用 `--max-steps` 从小到大试，找出第一次进 Handler 的步数、跟重装值对个数。哪一问答不上来的话，咱们就翻回上面相应的段落再读一遍，问题跟小节是一一对应的。

::: tip 三层验证
- 🖥 电脑：IT 块、奇数函数指针、向量表那几段反汇编，咱们用 arm-none-eabi 工具链在开发电脑上真跑，贴的是真输出。
- 🔬 模拟器：本章主验证层。开机快照、二十步单步表、PSP 分身、SysTick 换班，咱们全在 micro-forge 里真跑，快照即证据。
- 🔌 真板：info registers 的完整名单、F5 单步看寄存器跳，等咱们把板子接上亲手看。
:::

---

处理器本体的第一篇收工。咱们把这颗内核摊给软件的家当点了名：十六个寄存器各就各位，xPSR 一个字装下了三个视图，Thumb-2 的混合编码和奇数地址对上了榫，两种模式也换了一班。r0 传参的分工还欠着，处理器本体的汇编那一篇会兑现。单步表里也还埋着几个没回答的问题：PC 的步子是 2 字节还是 4 字节，CPU 自己是怎么抢在前头分辨的？跳转的代价为什么高，IT 块省的到底是什么？读指令里的 PC，为什么读到的永远不是当前指令的地址？下一章咱们顺着取指令的路往处理器深处走，看流水线是怎么转的。咱们下一章见。
