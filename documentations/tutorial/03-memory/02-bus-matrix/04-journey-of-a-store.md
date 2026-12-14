---
title: 一条 store 的完整旅程：指令流和数据流在哪儿分岔
description: 跟着一条往 GPIOC 的 ODR 写数的 str 指令，从取指、译码、写缓冲一路走到桥后面的寄存器锁存，逐笔数总线 trace，看指令流和数据流在哪儿分岔、各走哪条道。
chapter: 3
order: 4
tags:
  - blue-pill
  - memory
difficulty: intermediate
---

# 一条 store 的完整旅程：指令流和数据流在哪儿分岔

[上一页](./03-bridges-and-mount-table)把路认全了：内核侧的三个口、中间的矩阵、通往 APB 的两座桥，住户的名字也一家一家敲出来了。可整条路咱们到现在都是分段看的，这一页咱们就把主角请出来，让它陪咱们把路从头走到尾。咱们的主角是一条 str 指令，让它把 GPIOC 的 ODR 写成 0x2000，咱们跟着它从取指一路走到锁存，总线的每一笔访问都让它报出来，咱们一笔一笔数。数完了您就能亲眼看到，指令流和数据流是在哪一步分的岔，为什么能各走各的道，以及模拟器看到的跟手册说的差在哪儿。

## 主角出场：一段六行的汇编

主角坐进的程序拢共六条指令，咱们把它存成 odr.s，源码贴在下面给您：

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
    ldr  r1, =0x40011000    /* GPIOC base, via literal pool */
    movs r2, #1
    lsls r2, #13            /* r2 = 0x2000, PC13 mask */
    str  r2, [r1, #12]      /* ODR <- 0x2000: the store we follow */
    ldr  r3, [r1, #12]      /* read it back */
park:
    b    park
```

布置咱们一行一行看。头一条 ldr 把 GPIOC 的基址 0x40011000 装进 r1，货是从字面量池里领的，字面量池就是编译器放在代码后面、专存常数的那一小块内存。跟着上场的 movs 和 lsls 把掩码装进 r2，货是 PC13 的 0x2000。真正的主角是第四条 `str r2, [r1, #12]`，它用的寻址花样是基址配立即数偏移，咱们在汇编那一篇的寻址方式里练过。偏移 12 也不是随手挑的：C 语言的硬件侧面那一章咱们手算过 GPIO_TypeDef 的成员位置，ODR 的偏移正好是 0x0C，也就是十进制的 12。末尾的 ldr 咱们让它把 ODR 读回来，给这段旅程留一份验收用的凭证。

编译链接的活咱们照旧来，工具链还是咱们用惯的 arm-none-eabi 那一套，链接脚本还是那八行的 f103.ld，反汇编咱们贴出来对个数：

```console
$ cd /tmp/p22
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o odr.o odr.s
$ arm-none-eabi-ld -T f103.ld -o odr.elf odr.o
$ arm-none-eabi-objdump -d odr.elf

odr.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	4902      	ldr	r1, [pc, #8]	@ (8000014 <park+0x2>)
 800000a:	2201      	movs	r2, #1
 800000c:	0352      	lsls	r2, r2, #13
 800000e:	60ca      	str	r2, [r1, #12]
 8000010:	68cb      	ldr	r3, [r1, #12]

08000012 <park>:
 8000012:	e7fe      	b.n	8000012 <park>
 8000014:	40011000 	.word	0x40011000
```

反汇编里有一处值得您停一下：头一条 ldr 的操作数写的是 `[pc, #8]`，汇编器把 `=0x40011000` 这个写法翻成了从字面量池取数。咱们看反汇编的末尾，0x40011000 这个词就排在 0x08000014 这个地址上，这个细节等会儿的 trace 里它会自己出场。

## 新仪器把总线的每一笔报出来

轮到上一页认下的新仪器上场了，`--trace-mmio` 报的就是总线上每一笔读写的地址、值、宽度和收货人。咱们让它跑五步：

```console
$ /home/charliechen/micro-forge/build/micro-forge run odr.elf \
    --max-steps 5 --trace-mmio
[micro-forge] state=Running stop=MaxSteps
[RD] 0x08000008 = 0x00004902 (H) OK FlatMemory
[RD] 0x08000014 = 0x40011000 (W) OK FlatMemory
[RD] 0x0800000A = 0x00002201 (H) OK FlatMemory
[RD] 0x0800000C = 0x00000352 (H) OK FlatMemory
[RD] 0x0800000E = 0x000060CA (H) OK FlatMemory
[WR] 0x4001100C = 0x00002000 (W) OK GPIOC
[RD] 0x08000010 = 0x000068CB (H) OK FlatMemory
[RD] 0x4001100C = 0x00002000 (W) OK GPIOC
```

五步指令跑出了八笔总线访问，咱们就让旅程顺着这八笔走。

## 头两笔：指令和常数，两个口都派了活

头一笔报的是取指，内核把 0x08000008 的半个词 0x4902 取了回来，那是第一条 ldr 的编码。地址落在代码区，拉的又是指令，所以真硬件上这笔访问走的是 I-Code。真硬件的取指是按词走的，手册写明 I-Code 上的取指全是词宽，一个 4 字节的词装得下两条 16 位的指令<RefLink id="1" preview="ARM DDI 0337E, 14.3 节 ICode bus interface" />，流水线那一篇认过的三词队列就垫在后面。模拟器的实现是一次取半个字，trace 里标着 (H) 的取指行就是它的手笔，这一点咱们往仪器册子记过一行。个中的换算咱们当面数一遍：0x08000008 和 0x0800000A 的两条编码，真硬件上一笔 0x08000008 的词取指就全装下了，模拟器把它们分成了两笔 (H)。

第二笔就有意思了：`[RD] 0x08000014 = 0x40011000`。地址还在代码区，咱们认得，它就是反汇编末尾的 0x08000014，可身份换了，这回咱们取到的是数。字面量池的家就安在这儿，第一条 ldr 要的 GPIOC 基址存在这儿。地址没变、身份变了，车道也就换了，真硬件上这笔读走的是 D-Code。数到这儿咱们就见到了三个口那一页说的机关：头两条指令已经把 I-Code 和 D-Code 两个口都派了活，咱们看到的分工是一个口拉指令、另一个口拉常数，分道看的是访问的身份，咱们在现场对上了。

## 中间三笔到第六笔：译码站定地址，写缓冲接货

第三笔到第五笔报的还是取指，movs、lsls、str 的编码挨个进门，末尾取的 0x60CA 就是主角的编码。译码站认出了它是 str，咱们看访存地址，它在译码这一拍就定下来了：r1 里的 0x40011000 加上立即数 12，算出的目标地址是 0x4001100C，咱们照导览页的叫法管它叫门牌，这一页往后咱们都沿用这个叫法。手册把这件事记在流水线的译码级名下，咱们翻译一下，负责访存的部件 LSU，它的地址就是在译码这一级用转发过来的寄存器值算出来的<RefLink id="2" preview="ARM DDI 0337E, 第 1 章流水线级说明（图 1-2）" />。

第六笔是主角的货出手：`[WR] 0x4001100C = 0x00002000 (W) OK GPIOC`。咱们从执行站（流水线里真正干活的执行级）这边看起。str 在流水线的视角下完工只用一拍，这不是咱们吹的，手册给它记了一笔：核心的写缓冲专门优化 `STR rx,[ry,#imm]` 这个立即数偏移的形式，下一条指令的执行可以跟这笔写的数据相重叠，所以在流水线看来它就是单周期<RefLink id="3" preview="ARM DDI 0337E, 1.7 节 Store buffers" />。真正接住货的是一入口的写缓冲，手册给的说法是，发往 D-Code 和 System 总线的缓冲写都要过它<RefLink id="4" preview="ARM DDI 0337E, 14.11 节 Write buffer" />。货进了缓冲，落地的事就是后话了，流水线早就翻了篇。咱们补一句手册里的小字：这个写缓冲只在总线等它的时候才用，总线不等的话这笔写当场就在总线上走完。模板的固件总线是 64 MHz 对 64 MHz 的零等待配法，咱们这笔写落在哪种情形，那咱们得看总线当拍忙不忙，咱们不替它拍板。

出了写缓冲，咱们跟着货往下走。咱们看 0x4001100C 落在了外设区，那是 System 口的地盘，写请求就这样上了 AHB 干线。进了矩阵呢，此刻矩阵上没有别的车，睡着的 DMA 也还没醒，仲裁当场就放行了。目标地址落在 APB2 的门牌段，矩阵把它递给了 2 号桥，桥再把 AHB 的节奏转成 APB 的节奏。旅程的最后一站，GPIOC 的 ODR 把 0x2000 锁了下来，第 13 位变成了 1。OK 后面的 GPIOC 就是总线认出来的收货人，这一层模拟器跟真芯片对得上：地址到了，货到了，收货人也报了名。

整条路咱们把它画成图，您一眼就能看全：

```mermaid
flowchart LR
    FE["取指 0x0800000E<br/>编码 0x60CA，走 I-Code"] --> DEC["译码级<br/>算出访存地址 0x4001100C"]
    DEC --> WB["写缓冲<br/>货先落这儿，流水线翻篇"]
    WB --> SYS["System 口"]
    SYS --> MTX["总线矩阵<br/>仲裁放行"]
    MTX --> BR["AHB 到 APB 的桥<br/>2 号桥，转节奏"]
    BR --> ODR["GPIOC ODR<br/>0x2000 锁存，PC13 变成 1"]
    FE2["取指 0x08000010<br/>下一条 ldr，走 I-Code 直达 Flash"] -.并行.-> FE
```

## 第七笔：分岔在这儿现了形

第七笔讲的是这一页的正题，咱们等的就是它。`[RD] 0x08000010 = 0x000068CB`，咱们看它紧跟在 WR 的后面，是负责读回的 ldr 的取指。模拟器是串行的，一条指令做完了才轮到下一条，所以取指排在了写的后面，这是它的诚实。真硬件上的两件事是能同拍的：写的货还在 System 的道上跑，I-Code 的道上取指单元已经在拉 0x08000010 了。这是因为 I-Code 在咱们上一页认下的地图里根本不进矩阵，它是从内核直通 Flash 接口的，这笔取指连排队的资格都没有，直通道在这儿派上了用场。

指令流和数据流就从 str 这里分了岔，各上各的道，互不打扰地一路跑下去。编程模型那一篇说的能并行的就并行，咱们落到总线上见到的就是这个样子。咱们要分得清哪份证据来自哪边：模拟器给咱们看的是顺序，并行那一层是手册说的。咱们看两份证据，其实没打架，只是各自看到了一半。

## 第八笔：读回来对数

第八笔做的是验收。读回的 ldr 走了同一条路，把 ODR 的 0x2000 捞了回来。咱们拿快照对个数：

```console
$ /home/charliechen/micro-forge/build/micro-forge run odr.elf \
    --max-steps 5 --snapshot-json odr_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → odr_snap.json
$ jq '.cpu | {pc, r1: .regs.r1, r2: .regs.r2, r3: .regs.r3}' odr_snap.json
{
  "pc": "0x08000012",
  "r1": "0x40011000",
  "r2": "0x00002000",
  "r3": "0x00002000"
}
$ jq '.peripherals.gpio[2]' odr_snap.json
{
  "port": "C",
  "odr": "0x00002000"
}
```

r3 里装着读回的 0x2000，外设自己报出来的 odr 也是 0x2000，货真的到了。这段旅程可以收尾了：从 0x0800000E 的编码出发，到 0x4001100C 的锁存收束，中间过了写缓冲、System 口、矩阵、桥，每一站咱们都拿到了落点。

## 旅程两头的边界

两头咱们各补一句边界。咱们整字写 ODR，图的是路途清楚，工程里操作单个引脚走的是 BSRR，它能免掉读改写的险，那是 GPIO 外设那一章的正题。ODR 的下一站是引脚驱动器，0x2000 真要把 PC13 的电平拉起来，还得模式配置配对了才行，咱们同样留给那一章讲全。模拟器收到 ODR 的写会发一个引脚翻转事件，GUI 仪表盘里会跳的 C13 小灯就是它，咱们正文统一走命令行，知道有这么回事就行。

真硬件上的那层并行，I-Code 拉着下一条的取指、System 同时还在跑写的差事，咱们在模拟器里看不到，它给的只是顺序。这一层咱们留给真板，把要观察的东西记下来：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们用调试器抓总线上的访问时序来看）。
要观察什么：咱们想看 str 的写还在 System 口上跑的时候，I-Code 上是否同时来了下一指令的取指，两股流量真的并行。
预期现象：咱们按手册的口径推，写的访存跟下一条指令的取指应当在相邻的周期里各跑各的、互不等待，不像咱们在模拟器里看到的那样排队。
手册依据：ARM DDI 0337E 的 1.7 节 Store buffers，里面写下一条指令的执行可以跟写的数据相重叠，而 14.11 节 Write buffer 写明缓冲写走一入口的写缓冲。
记录：待填的模板，咱们还没在开发板上验证过。
:::

路走通了，可有一道手续咱们还没验。桥后面的那些门牌不是随时都收货的，复位之后外设的时钟全关着，不开钟的话，写进寄存器的数就是白写的。这道前置手续怎么验，黄金模板里 `__HAL_RCC_GPIOC_CLK_ENABLE` 那个宏为什么写完使能还要回读一次，[下一页](./05-clock-gating)咱们对着地址把它验明白。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="14.3 ICode bus interface"
    quotes="All fetches are word wide."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="第 1 章，流水线级说明与图 1-2"
    quotes="De — Instruction decode, generation of LSU address using forwarded register ports"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.7 Store buffers"
    quotes="The core store buffer optimizes the case of STR rx,[ry,#imm] which is common in compiled code. This means that the next opcode can overlap the store's data phase, reducing the opcode to a single cycle from the perspective of the pipeline."
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="14.11 Write buffer"
    quotes="To prevent bus wait cycles from stalling the processor during data stores, buffered stores to the DCode and System buses go through a one-entry write buffer. || The write buffer is only used if the bus waits the data phase of the buffered store, otherwise the transaction completes on the bus."
  />
</ReferenceCard>
