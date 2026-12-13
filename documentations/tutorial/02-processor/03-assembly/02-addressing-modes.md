---
title: 寻址方式：地址由访存指令当场算出来
description: 方括号里的几种给法，前索引与后索引的写回差别，高寄存器为什么要走 32 位编码，字面量池把大常数藏在 .text 的尾巴上
chapter: 2
order: 2
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 寻址方式：地址由访存指令当场算出来

[上一页](./01-instruction-map)咱们把指令的名字数完了：962 条真固件指令里只认得出 44 个名字，访存那一桌是最重的，ldr 一条就出了场 219 次。名字认完了，这一页咱们钻进方括号里去。一条 ldr 或 str 真正的分量落在方括号里那副给地址的办法上，助记符倒只是个名字：地址是访存指令当场算出来的，算的原料全写在指令里。您读完这一页，这三件事就答得出来了：方括号里的地址有哪几种给法，叹号和写回是怎么回事，`ldr r1, =0x20000100` 里的大常数究竟住在哪。

仪器咱们照旧交代。模拟器用的还是 micro-forge，编译与反汇编用的还是 arm-none-eabi 那一套，这一页贴的输出都是咱们在开发电脑上真跑出来的。笔者的工作目录是 /tmp/p13，您自己跑的话路径随意换，链接脚本用的还是那八行的 f103.ld。

方括号咱们其实早就见过一副最朴素的。C 语言的硬件侧面那一章里，led_on 靠 `str r3, [r0, #16]` 把值写进了 BSRR，方括号里的一个基址寄存器加一个立即数偏移，地址就这么当场算了出来。那会儿咱们只用了它，这一页咱们把整套给法摆开。

## 方括号里住着几种给法

Armv7-M 架构手册把这套办法写在装载与存储指令一章的寻址方式小节里：访存地址由两部分拼成，一部分是基址寄存器的值，另一部分是偏移的值。偏移的来路有三种，立即数、别的寄存器、移位过的寄存器都行。偏移和基址的组合方式也有三种，咱们挨个记：偏移算进了地址、基址不动的是普通偏移，加了偏移再写回基址的是前索引，取完数再加偏移写回的是后索引<RefLink id="1" preview="ARM DDI 0403E.e, A4.6.5 Addressing modes" />。手册这几行是本页的地图，咱们写一段程序，把常用的样式一条条跑一遍，再拿咱们的单步表逐行对。源码咱们存在 addr.s：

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
    ldr  r1, =0x20000100    /* r1 = scratch base, via literal pool */
    movs r2, #0x11          /* payload word */
    movs r3, #4             /* an offset living in a register */
    str  r2, [r1, #4]       /* [base + imm] = 0x11 */
    ldr  r4, [r1, #4]       /* r4 = 0x11, imm offset */
    ldr  r5, [r1, r3]       /* r5 = 0x11, register offset */
    movs r6, #1
    ldr  r7, [r1, r6, lsl #2]  /* r7 = 0x11, scaled register offset */
    ldr  r4, [r1, #8]!      /* pre-index writeback: r4 = [base+8], r1 = base+8 */
    ldr  r5, [r1], #4       /* post-index: r5 = [r1], then r1 = r1 + 4 */
    movs r2, #0x22
    movs r3, #0x33
    movs r4, #0x44
    stm  r1, {r2, r3, r4}   /* three words at base+12, base untouched */
    ldm  r1, {r5, r6, r7}   /* load them back, base still untouched */
    mov.w r8, #0x55         /* 32-bit encoding to reach the high half */
    add.w r9, r8, r8        /* r9 = 0xaa */
    mov.w r10, r1           /* objdump calls r10 "sl" */
    ldr.w r11, [r10]        /* r11 = [base+12] = 0x22, objdump calls r11 "fp" */
park:
    b    park
```

向量表还是两行的极简版，`ldr r1, =0x20000100` 把咱们带到 SRAM 里一块干净的草稿地，咱们手里的 SRAM 从 0x20000000 起，咱们在[内存映射一章](../../03-memory/01-memory-map/02-f103-on-the-map)摊开的分区图上见过它，落位的道理那一章手算过。编译链接的活照旧，反汇编咱们全贴出来，编码一栏咱们后面还要用：

```console
$ cd /tmp/p13
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o addr.o addr.s
$ arm-none-eabi-ld -T f103.ld -o addr.elf addr.o
$ arm-none-eabi-objdump -d addr.elf

addr.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	490e      	ldr	r1, [pc, #56]	@ (8000044 <park+0x4>)
 800000a:	2211      	movs	r2, #17
 800000c:	2304      	movs	r3, #4
 800000e:	604a      	str	r2, [r1, #4]
 8000010:	684c      	ldr	r4, [r1, #4]
 8000012:	58cd      	ldr	r5, [r1, r3]
 8000014:	2601      	movs	r6, #1
 8000016:	f851 7026 	ldr.w	r7, [r1, r6, lsl #2]
 800001a:	f851 4f08 	ldr.w	r4, [r1, #8]!
 800001e:	f851 5b04 	ldr.w	r5, [r1], #4
 8000022:	2222      	movs	r2, #34	@ 0x22
 8000024:	2333      	movs	r3, #51	@ 0x33
 8000026:	2444      	movs	r4, #68	@ 0x44
 8000028:	e881 001c 	stmia.w	r1, {r2, r3, r4}
 800002c:	e891 00e0 	ldmia.w	r1, {r5, r6, r7}
 8000030:	f04f 0855 	mov.w	r8, #85	@ 0x55
 8000034:	eb08 0908 	add.w	r9, r8, r8
 8000038:	ea4f 0a01 	mov.w	sl, r1
 800003c:	f8da b000 	ldr.w	fp, [sl]

08000040 <park>:
 8000040:	e7fe      	b.n	8000040 <park>
 8000042:	0000      	.short	0x0000
 8000044:	20000100 	.word	0x20000100
```

地址的拼法咱们画成一张图，再把它在 addr.s 里的样子列成表，每一行都出自咱们刚贴的那段真代码：

```mermaid
flowchart LR
    B["基址寄存器<br/>比如 r1 = 0x20000100"] --> F{偏移用哪种来路}
    O1["立即数 #4"] --> F
    O2["寄存器 r3"] --> F
    O3["缩放的寄存器<br/>r6, lsl #2"] --> F
    F --> A["访存地址 = 基址 + 偏移"]
    A --> W{基址要写回吗}
    W -- "不带叹号" --> N["基址不动"]
    W -- "叹号在括号里<br/>前索引" --> U["加偏移取数<br/>再把新地址写回基址"]
    W -- "偏移在括号外<br/>后索引" --> U2["按原基址取数<br/>再加偏移写回"]
```

| 给法 | 一行实例 | 地址或操作数怎么来 |
| --- | --- | --- |
| 立即数 | `movs r2, #0x11` | 操作数本身就是数 |
| 寄存器 | `mov.w r10, r1` | 操作数是寄存器里的值 |
| 立即数偏移 | `str r2, [r1, #4]` | 基址加常数 |
| 寄存器偏移 | `ldr r5, [r1, r3]` | 基址加寄存器 |
| 缩放的寄存器偏移 | `ldr r7, [r1, r6, lsl #2]` | 基址加左移过的寄存器 |
| 前索引写回 | `ldr r4, [r1, #8]!` | 加完偏移再写回 r1 |
| 后索引 | `ldr r5, [r1], #4` | 访存完再走偏移并写回 |
| PC 相对 | `ldr r1, [pc, #56]` | 大常数藏在代码末尾，本页末尾专门讲 |

表里头两行交代的是操作数本身的来路，它们其实还没沾到访存，剩下的行全是方括号里的门道。缩放偏移里那道 `lsl #2` 咱们这页照着用就好，它的来历[下一页](./03-barrel-shifter)专门讲。

## 单步表：顺着 r1 这一列看写回

两种写回咱们嘴上说清了，单步表这就替咱们看 r1 到底动没动。做法还是咱们用熟的老配方，每一轮咱们都重跑、限定条数、拍快照，jq 抠出咱们关心的几列：

```console
$ for n in $(seq 0 21)
  do
    /home/charliechen/micro-forge/build/micro-forge run addr.elf \
        --max-steps $n --snapshot-json a$n.json 2>/dev/null
    jq -r --argjson n $n '[$n, .cpu.pc, .cpu.regs.r1, .cpu.regs.r4, .cpu.regs.r5,
        .cpu.regs.r6, .cpu.regs.r7, .cpu.regs.r9, .cpu.regs.r11] | @tsv' a$n.json
  done
0	0x08000008	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000
1	0x0800000a	0x20000100	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000
2	0x0800000c	0x20000100	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000
3	0x0800000e	0x20000100	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000
4	0x08000010	0x20000100	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000
5	0x08000012	0x20000100	0x00000011	0x00000000	0x00000000	0x00000000	0x00000000	0x00000000
6	0x08000014	0x20000100	0x00000011	0x00000011	0x00000000	0x00000000	0x00000000	0x00000000
7	0x08000016	0x20000100	0x00000011	0x00000011	0x00000001	0x00000000	0x00000000	0x00000000
8	0x0800001a	0x20000100	0x00000011	0x00000011	0x00000001	0x00000011	0x00000000	0x00000000
9	0x0800001e	0x20000108	0x00000000	0x00000011	0x00000001	0x00000011	0x00000000	0x00000000
10	0x08000022	0x2000010c	0x00000000	0x00000000	0x00000001	0x00000011	0x00000000	0x00000000
11	0x08000024	0x2000010c	0x00000000	0x00000000	0x00000001	0x00000011	0x00000000	0x00000000
12	0x08000026	0x2000010c	0x00000000	0x00000000	0x00000001	0x00000011	0x00000000	0x00000000
13	0x08000028	0x2000010c	0x00000044	0x00000000	0x00000001	0x00000011	0x00000000	0x00000000
14	0x0800002c	0x2000010c	0x00000044	0x00000000	0x00000001	0x00000011	0x00000000	0x00000000
15	0x08000030	0x2000010c	0x00000044	0x00000022	0x00000033	0x00000044	0x00000000	0x00000000
16	0x08000034	0x2000010c	0x00000044	0x00000022	0x00000033	0x00000044	0x00000000	0x00000000
17	0x08000038	0x2000010c	0x00000044	0x00000022	0x00000033	0x00000044	0x000000aa	0x00000000
18	0x0800003c	0x2000010c	0x00000044	0x00000022	0x00000033	0x00000044	0x000000aa	0x00000000
19	0x08000040	0x2000010c	0x00000044	0x00000022	0x00000033	0x00000044	0x000000aa	0x00000022
20	0x08000040	0x2000010c	0x00000044	0x00000022	0x00000033	0x00000044	0x000000aa	0x00000022
21	0x08000040	0x2000010c	0x00000044	0x00000022	0x00000033	0x00000044	0x000000aa	0x00000022
```

咱们顺着 r1 这一列看写回。第 1 步之后的 r1 是 0x20000100，咱们往后数七步，它纹丝不动地停在原地，因为两种偏移都只拿咱们的基址算地址，算完了也不碰基址本身。第 9 步它跳到了 0x20000108，干活的正是前索引写回，偏移当场加上了，r1 顺手改成了新值。第 10 步又走到了 0x2000010c，后索引的顺序反着来，按原来的 r1 访了存，访完了再把偏移加上写回去。

两种写回的分界就在叹号和位置上：叹号在方括号里头是算完再取，偏移在方括号外头是取完了再算。读反汇编的时候您就照这个位置认，写回认错了一件，后面接着用基址的指令就全跟着错了。

::: warning
写回动的是基址寄存器本身。要是后面的代码还打算用原来的基址，前索引或后索引就会把它的值悄悄挪走，咱们查这类问题就到单步表里顺着基址那一列看，它哪一步动了，写回就在哪一步露了头。
:::

往后的 stm 和 ldm 都不带叹号，r1 就停在 0x2000010c 不动了，咱们在表里看得清清楚楚。第 13 步把 0x44 装进了 r4 当第三份载荷，第 14 步的 stm 把三个词写了出去，第 15 步的 ldm 又把它们读回来，r5、r6、r7 装上了 0x22、0x33、0x44，基址从头到尾都清清白白的。咱们要是带上了叹号，r1 会走掉整整 12 字节的距离。

不带叹号的写法也不是白来的，咱们从编码上就能看出来：16 位的多寄存器形式天生就带写回，想不写回的话反而要动用 32 位编码，反汇编里 e881、e891 开头的两条就是这么编出来的。

编码那一栏咱们还看出一条规律。立即数偏移、寄存器偏移用的是四个十六进制位的 16 位编码，越往后花样就越多了，缩放偏移、两种写回、无写回的多寄存器，用的全是八位开头的 32 位编码。指令想干的活越精细，编码也就越宽了，这个规律您在别的反汇编里随处可以对着验。

## 高寄存器与 objdump 的别名

编程模型那一章还欠着咱们一位旧相识：R8 到 R12 五位，说好到 32 位编码密集的代码里再见。addr.s 的尾巴上就是见面礼，`mov.w r8, #0x55`、`add.w r9, r8, r8`、`mov.w r10, r1`、`ldr.w r11, [r10]` 四条用的全是 32 位编码，单步表里第 17 步的 r9 装上了 0xaa，第 19 步的 r11 捞回了 0x22，动作跟咱们安排的一样。

16 位的编码也不是全够不着它们，`mov r8, r1`、`add r8, r1` 这样的窄形式咱们就够得着（编码 4688 与 4488）。但像装立即数、当访存基址、带移位这样的活，高寄存器就只能走 32 位的编码了。

反汇编里还有一层别名咱们要认。objdump 把 r10 印成了 sl，r11 印成了 fp，r12 印成了 ip。这些名字是 ARM 文档里的历史叫法，ip 的全称是 intra-procedure-call scratch，意思是调用过程之间可以随便使的草稿寄存器，黄金模板的 main 里那句 `mov.w ip, #1` 用的就是它。您读反汇编时见到 sl、fp、ip 别慌，它们就是 r10、r11、r12 的别名，本页的表里咱们统一用编号叫。

## 字面量池：大常数住在 .text 的尾巴上

`ldr r1, =0x20000100` 这一行里还藏着一位咱们认过的老朋友。16 位编码里没给这么大的立即数留座位，汇编器就把常数 0x20000100 存进了 .text 的尾巴上，也就是咱们在反汇编末行看到的那个 `.word 0x20000100`，指令本身编成了 PC 相对的字面量加载 `ldr r1, [pc, #56]`，执行的时候从代码自己身边把常数取了回来。这样的常数仓库行话叫字面量池，PM0056 把 PC 相对表达式的算法写得很明白，取数用的 PC 是当前指令地址加四，偏移由汇编器算好了填进指令里，偏移太大了汇编器就直接报错<RefLink id="2" preview="PM0056 Rev 7, 3.3.6 PC-relative expressions" />。这个手法咱们在 C 语言的硬件侧面那一章认过、编程模型那一章又认过，到了这一页它就是咱们的日常。

方括号的样式到这儿摆全了，还剩缩放偏移里那道 `lsl #2` 的来历没摊开。移位能捎在指令里、不另花一条指令的便宜，靠的是桶形移位器，[下一页](./03-barrel-shifter)咱们专门讲它。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="A4.6.5 Addressing modes"
    quotes="The address for a load or store is formed from two parts: a value from a base register, and an offset || The offset and base register can be used in three different ways to form the memory address. The addressing modes are described as follows: Offset / Pre-indexed / Post-indexed"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="3.3.6 PC-relative expressions"
    quotes="For all other instructions that use labels, the value of the PC is the address of the current instruction plus four bytes, with bit[1] of the result cleared to 0 to make it word-aligned || If the offset is too big, the assembler produces an error"
  />
</ReferenceCard>
