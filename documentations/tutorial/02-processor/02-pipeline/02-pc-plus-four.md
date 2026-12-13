---
title: 读 PC 读到加 4：取指走在前头
description: 指令里读到的 PC 为什么是自身地址加 4，Armv7-M 怎么把这个读数写进合同，字面量加载的对齐变体是怎么回事，以及在模拟器上真跑对证时哪几条指令的读数靠得住。
chapter: 2
order: 2
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 读 PC 读到加 4：取指走在前头

上一页咱们把流水线搭了起来，取指抢在执行前头这件事您已经看见了：满队时三条指令同时在场，执行工位里的第 N 条干活的时候，第 N+2 条已经取进来了。编程模型那一章的单步表里还站着一个没收尾的机关：反汇编里那行 `ldr r3, [pc, #8]`，指令自己住的地址是 0x08000060，读数的落点却是 0x0800006c，中间多出的正是那个 4。当时咱们说答案是流水线那一章给的，现在咱们就在这一页把它兑现了。您读完这页，就能说清指令里读到的 PC 到底是什么、咱们能在哪份文书里找到它，还有在模拟器里做读 PC 的取证时，哪几条指令的读数靠得住。

## 合同把读数写死：地址加 4

咱们开门见山：指令里读到的 PC，是它自己的地址加 4。这句话咱们不用自己证，Armv7-M 架构手册在讲 UAL（Arm 的统一汇编语法，咱们这几章写的汇编就是它）怎么用标号的一节里，把取值的办法一步一步写了下来，咱们原样转述：一条指令的 PC 值，对 Thumb 指令来说就是它的地址加 4。咱们再记对齐的版本：Align(PC,4) 是 PC 值跟 0xFFFFFFFC 按位与出来的结果，作用就是把低两位清了零、对齐到 4 字节<RefLink id="1" preview="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e, A4.2.2 Use of labels in UAL instruction syntax" />。

咱们看条款，里面只写了一条公式，通篇没有提宽度的事，16 位的指令也好，32 位的也好，所以两种宽度的指令读到的偏移是同一个数。这一点对咱们写代码的人很受用：您在 C 里嵌一行汇编、或者读反汇编对地址的时候，咱们用不着判断指令多宽再算 PC，用的公式是同一个。

有一类指令走的是变体。字面量加载（ldr 的 pc 相对形式，指令带上一个偏移、去读池子里的数）跟 adr、add、sub 带 pc 的编码，读到的数要对齐：地址加 4 之后，再把低两位清了零，得到对齐到 4 的读数<RefLink id="2" preview="Armv7-M Architecture Reference Manual, A7.7.44 LDR (literal), pseudo-code: base = Align(PC,4)" />。对齐这一步什么时候会造成差别？只在指令住的位置不是 4 的倍数的时候。咱们把这一页取证程序里的读 PC 指令全摆在 4 对齐的地址上，两条规则算出来的数就重合了，落点正好是自身地址加 4。

## 为什么偏偏是 4：取指走在前头

数字是合同定好的，来历咱们到施工那一层找。上一页咱们说过，流水线的取指工位抢在执行工位前面：一条指令挪到执行工位开始干活的时候，排在它后面的指令已经取进来了，取指的地址也往前挪了。所以在它执行、也就是它读 PC 的那一刻，PC 指着的已经是再下一条指令的位置。16 位的指令自己占 2 字节，下一条就排在它前面 2 字节的地方，再往前就是加 4 的位置了。

您可能会问，那这个 4 是不是跟着流水线怎么修的走的？换个内核、取指多抢几步，读数会不会跟着变？这正是合同和施工的分工要回答的地方：加多少不看施工的心情，架构手册用伪代码把它写成了一条谁都得照办的读数定义，任何实现 Thumb 指令集的处理器都一样。咱们写代码的时候能依赖的只有合同里的条款，施工那一层流水线爱怎么变就怎么变，轮不到咱们操心。这个分工咱们不陌生，编程模型那一章就铺垫过了，这一页正好用在一个具体的数上。

下一个自然会冒出来的问题是：指令要是半路跳走了，前面取好的那些怎么办？跳转要罚的拍数，在流水线的开销里是大头，咱们在下一页[跳转的代价](./03-branch-cost)里正面算。

## 上模拟器对证

条款念完了，咱们真跑对一遍。取证程序这么设计：一条 `mov r0, pc`，把最顺手的读 PC 写法拿出来比。再看 adr 的写法，咱们给它特意用了零偏移，汇编器算出的偏移是 0，读出来的就是基址本身，PC 的读数直接现了形。咱们再配两条字面量加载，一条用的 32 位编码，另一条用的 16 位编码，正好把两种宽度都验了。读 PC 的指令全部坐在 4 对齐的地址上，两条规则算出来的数就重合了，对起数来省事了。咱们把它存在 pcrd.s 里：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .align 2
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    mov   r0, pc           /* the plainest PC read, on the table too */
    nop                    /* pad: put the adr on a 4-aligned address */
here:
    adr   r1, four_ahead   /* offset 0: r1 = this address + 4 */
    nop
four_ahead:
    ldr.w r2, [pc, #8]     /* 32-bit literal load, base = this + 4 */
    ldr   r3, [pc, #0]     /* 16-bit literal load, reads word at this + 4 */
    b     park             /* jump over the two data words */
    .word 0x0BADF00D       /* the word ldr r3 reads */
    .word 0xFEEDFACE       /* the word ldr.w r2 reads */
park:
    b    park
```

向量表跟链接脚本还是前面各章的老路数，链接脚本就是那八行的 f103.ld。编译和反汇编的活照旧，笔者把地址全标在下面了，工作目录用的是 /tmp/p12，您自己跑的话随意换：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o pcrd.o pcrd.s
$ arm-none-eabi-ld -T f103.ld -o pcrd.elf pcrd.o
$ arm-none-eabi-objdump -d pcrd.elf

pcrd.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	4678      	mov	r0, pc
 800000a:	bf00      	nop

0800000c <here>:
 800000c:	a100      	add	r1, pc, #0	@ (adr r1, 8000010 <four_ahead>)
 800000e:	bf00      	nop

08000010 <four_ahead>:
 8000010:	f8df 2008 	ldr.w	r2, [pc, #8]	@ 800001c <four_ahead+0xc>
 8000014:	4b00      	ldr	r3, [pc, #0]	@ (8000018 <four_ahead+0x8>)
 8000016:	e003      	b.n	8000020 <park>
 8000018:	0badf00d 	.word	0x0badf00d
 800001c:	feedface 	.word	0xfeedface

08000020 <park>:
 8000020:	e7fe      	b.n	8000020 <park>
 8000022:	bf00      	nop
```

反汇编末尾那行 nop 是汇编器垫的：`.align 2` 把 .text 段的对齐抬到了 4，段尾就垫了条 nop 凑整。前面判宽那一页的 walk 程序咱们只给了段对齐 2，就没有这个尾巴了。

跑之前咱们在纸上把预言写好了。住在 0x0800000c 的 adr 用了零偏移，咱们预期 r1 出 0x08000010。住在 0x08000010 的 ldr.w 基址加偏移是 0x14 加 8，咱们预期 r2 捞到 0xFEEDFACE。住在 0x08000014 的 ldr 基址加偏移是 0x18 加 0，咱们预期 r3 出 0x0BADF00D。`mov r0, pc` 按合同的读数该是 0x0800000c。然后咱们还是走单步表的老一套：重跑、限定条数、拍快照，凑出下面的八行来：

```console
$ for n in $(seq 0 7)
  do
    /home/charliechen/micro-forge/build/micro-forge run pcrd.elf \
        --max-steps $n --snapshot-json ps$n.json 2>/dev/null
    jq -r --argjson n $n '[$n, .cpu.pc, .cpu.regs.r0, .cpu.regs.r1,
        .cpu.regs.r2, .cpu.regs.r3] | @tsv' ps$n.json
  done
0	0x08000008	0x00000000	0x00000000	0x00000000	0x00000000
1	0x0800000a	0x08000008	0x00000000	0x00000000	0x00000000
2	0x0800000c	0x08000008	0x00000000	0x00000000	0x00000000
3	0x0800000e	0x08000008	0x08000010	0x00000000	0x00000000
4	0x08000010	0x08000008	0x08000010	0x00000000	0x00000000
5	0x08000014	0x08000008	0x08000010	0xfeedface	0x00000000
6	0x08000016	0x08000008	0x08000010	0xfeedface	0x0badf00d
7	0x08000020	0x08000008	0x08000010	0xfeedface	0x0badf00d
```

咱们逐行验收下来，头一行就出了意外。第 1 步的 r0 是 0x08000008，`mov r0, pc` 把指令自己的地址原样搬了进来，少的正是那个 4。合同里的答案该是 0x0800000c，架构手册的伪代码写得明白，真芯片上是不会少的。这是模拟器没对齐合同的一处，咱们把它记进册子。册子是咱们给模拟器和真芯片对不上的行为记的清单。仪器册子这个名字是咱们在本页起的，头一行记录也是咱们本页记下的，这个名字咱们后面一直用。咱们要给模拟器记短处的主意，是从编程模型那一章讲单步表的时候接过来的。这一行记的是：在模拟器里做读 PC 的取证，别走 mov 的路子，本页验过的正是它，读的时候少加了 4。至于 addw 和 subw（加、减立即数的 32 位编码）在模拟器里的表现，咱们这一页没有摆出数据，所以咱们不敢替它们打包票，您真要用的时候，拿一条本页这样的取证程序自己验一遍最稳。

好在 adr 和两种字面量加载在模拟器里都算对了。第 3 步的 r1 是 0x08000010，adr 的加 4 分毫不差，读出来的 0x10 恰好是 four_ahead 的住址，也就是隔着一条 nop 的下一条指令。第 5 步的 r2 捞到了 0xFEEDFACE，第 6 步的 r3 捞到了 0x0BADF00D，两条字面量加载全中了。r2 用的是 32 位编码，r3 用的是 16 位编码，宽度换了一轮，偏移倒是纹丝不动，合同里只写一条公式的意思，咱们两种宽度都亲手摸到了。编程模型那一章那行 0x08000060 的 ldr 也跟合同对上了：0x60 加 4 再加 8 的算式，落点正是 0x6c 的字面量池。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们把 pcrd.s 烧进板子，咱们跑到 `mov r0, pc` 执行完之后停了下来，用调试器读 r0 的值。
预期现象：咱们读到的应当是 0x0800000c，比指令自己的地址 0x08000008 多 4，理由是手册 A4.2.2 节写明的读数定义。
手册依据：Armv7-M 架构手册（ARM DDI 0403E.e）的 A4.2.2 节，PC 值写的是地址加 4。
记录：待填的模板，咱们还没在开发板上验证过。
:::

咱们把这个 4 的两面都看过了：施工的那一层，它就长在取指抢前头的这件事上。合同的那一层呢，它是一条谁都得照办的读数定义了。不过取指抢前头还有另一面：指令要是半路跳走，提前取好的就白取了。跳转罚多少拍、IT 块怎么省，下一页咱们接着算。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2010"
    chapter="A4.2.2 Use of labels in UAL instruction syntax"
    quotes="The PC value of an instruction is its address plus 4 for a Thumb instruction. The Align(PC,4) value of an instruction is its PC value ANDed with 0xFFFFFFFC to force it to be word-aligned."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2010"
    chapter="A7.7.44 LDR (literal)"
    quotes="base = Align(PC,4); address = if add then (base + imm32) else (base - imm32);"
  />
</ReferenceCard>
