---
title: 桶形移位器：移位捎在指令里
description: 第二个操作数在进 ALU 的路上顺道过一道移位，gcc 怎么把 a[i] 编成一条带缩放的访存，捎带移位与单花一条指令的差别落在标志位上
chapter: 2
order: 3
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 桶形移位器：移位捎在指令里

[上一页](./02-addressing-modes)咱们钻了方括号，把地址的给法摆全了，收尾时留了一件没摊开的礼物：`ldr r7, [r1, r6, lsl #2]` 的方括号里，第二个操作数自带了一道左移。这一页咱们把它摊开。您读完这一页，这三件事就答得出来了：为什么移位不用另花一条指令，gcc 把天天写的 a[i] 编成了什么样子，捎带移位和单花一条移位指令的差别究竟落在哪。

仪器咱们照旧交代。模拟器用的还是 micro-forge，编译与反汇编用的还是 arm-none-eabi 那一套，这一页贴的输出都是咱们在开发电脑上真跑出来的。笔者的工作目录还是 /tmp/p13，链接脚本用的还是那八行的 f103.ld。

## 进料口：第二个操作数顺路过一道移位

那道 `lsl #2` 不是访存指令的特权。PM0056 把这件事写在灵活的第二操作数一节里：多数通用数据处理指令的第二操作数（手册里叫 operand2），咱们可以填一个常数，咱们也可以填一个寄存器，寄存器后面咱们还能捎一道可选的移位，可选的路数手册列了五种：ASR、LSL、LSR、ROR 和 RRX<RefLink id="1" preview="PM0056 Rev 7, 3.3.3 Flexible second operand" />。同一本手册的移位操作一节把两条路写在了同一个名单里：移位可以由 ASR、LSL 这些指令直接做，结果写进目的寄存器，也可以在指令算 operand2 的路上捎带做，结果只交给指令自己用，捎带的写法用的正是同一套移位操作<RefLink id="2" preview="PM0056 Rev 7, 3.3.4 Shift operations" />。同一节里咱们还要记一条限制：指定了移位的话，移位作用在 Rm 的值上，算出来的 32 位结果交给指令用，寄存器 Rm 自己的内容不动。

这颗处理器里真正干移位活的部件，咱们管它叫桶形移位器。它坐在寄存器堆和 ALU 中间（ALU 是处理器里做加减与位运算的那口算锅），第二个操作数进 ALU 的路上顺道过一道移位，移位量咱们直接写进指令里，所以咱们不用为移位另花一条指令。咱们把它画成一条路，您对着方括号的写法看：

```mermaid
flowchart LR
    R["寄存器堆<br/>r1、r6 各自的原值"] --> S{第二操作数<br/>带不带移位}
    S -- "r6, lsl #2" --> B["桶形移位器<br/>把 r6 左移两位"]
    S -- "光一个寄存器<br/>或常数" --> A
    B --> A["ALU<br/>拿第一操作数和进料的结果算"]
    A --> O["结果写回目的寄存器"]
```

写法上的几个格子咱们照手册的口径记清楚。访存那一侧记一格：`ldr` 与 `str` 的寄存器偏移形式允许咱们写 `LSL #n`，n 的取值限制在 0 到 3，您顶多能把偏移放大八倍<RefLink id="3" preview="PM0056 Rev 7, 3.4.3 LDR and STR, register offset" />。数据处理那一侧的第二操作数，LSL #n 的 n 从 1 到 31，ASR 和 LSR 的 n 最多到 32。两边的范围咱们读反汇编时分着记，别把访存的额度套到算术指令头上。

还有一个细节值得您留一眼。手册在讲条件标志的一节里写了，进位的发生来路有一条是“传送或逻辑指令里的内联桶形移位操作”<RefLink id="4" preview="PM0056 Rev 7, 3.3 Conditional execution, The condition flags" />。也就是说捎带的移位在个别场合会碰标志位，碰不碰咱们后面拿真跑的表看。

## 拿 gcc 验：a[i] 一条指令收工

移位白送的事到底值多少，咱们拿 gcc 验。C 里最日常的下标访问，编出来就是它的样子：

```c
int get(const int *a, int i)
{
    return a[i];
}

void put(int *a, int i, int v)
{
    a[i] = v;
}

void set_bit(volatile unsigned int *r, int n)
{
    *r |= 1u << n;
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c idx.c -o idx.o
$ arm-none-eabi-objdump -d idx.o

idx.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <get>:
   0:	f850 0021 	ldr.w	r0, [r0, r1, lsl #2]
   4:	4770      	bx	lr
   6:	bf00      	nop

00000008 <put>:
   8:	f840 2021 	str.w	r2, [r0, r1, lsl #2]
   c:	4770      	bx	lr
   e:	bf00      	nop

00000010 <set_bit>:
  10:	2301      	movs	r3, #1
  12:	6802      	ldr	r2, [r0, #0]
  14:	408b      	lsls	r3, r1
  16:	4313      	orrs	r3, r2
  18:	6003      	str	r3, [r0, #0]
  1a:	4770      	bx	lr
```

get 和 put 各自用一条指令就收了工：`ldr.w r0, [r0, r1, lsl #2]` 和 `str.w r2, [r0, r1, lsl #2]`。咱们天天写的 a[i]，落到指令就是一条带缩放的访存，基址 a 住进了 r0、下标 i 住进了 r1，乘四的放大白送在指令里，int 的四字节宽度就体现在移位量 2 上。

set_bit 是另一种形态的移位。1u 左移 n 的 n 是变量，gcc 用了 16 位的 `lsls r3, r1`，那是移位量装在寄存器里的形式，最后再把结果 orr 拼了回去。您在 C 语言的硬件侧面那一章见过的 SET_BIT 宏，落到底层就是它的样子。

## 自己写对比：捎移位与单花一条

gcc 的产物摆在这儿了，咱们再自己动手，把捎移位的写法和单花一条的写法摆在一起。源码咱们存在 bshift.s，选的数故意挑了会溢出的 0x7ffffffd，为的就是让标志位说话：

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
    ldr  r0, =0x7ffffffd
    movs r1, #1
    add.w r4, r0, r1, lsl #2   /* one instruction: shift rides along, flags untouched */
    lsls r2, r1, #2            /* two instructions: */
    adds r3, r0, r2            /* same result, but flags move */
park:
    b    park
```

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o bshift.o bshift.s
$ arm-none-eabi-ld -T f103.ld -o bshift.elf bshift.o
$ arm-none-eabi-objdump -d bshift.elf

bshift.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	4803      	ldr	r0, [pc, #12]	@ (8000018 <park+0x4>)
 800000a:	2101      	movs	r1, #1
 800000c:	eb00 0481 	add.w	r4, r0, r1, lsl #2
 8000010:	008a      	lsls	r2, r1, #2
 8000012:	1883      	adds	r3, r0, r2

08000014 <park>:
 8000014:	e7fe      	b.n	8000014 <park>
 8000016:	0000      	.short	0x0000
 8000018:	7ffffffd 	.word	0x7ffffffd
$ for n in $(seq 0 7)
  do
    /home/charliechen/micro-forge/build/micro-forge run bshift.elf \
        --max-steps $n --snapshot-json b$n.json 2>/dev/null
    jq -r --argjson n $n '[$n, .cpu.pc, .cpu.regs.r1, .cpu.regs.r2, .cpu.regs.r3,
        .cpu.regs.r4, .cpu.xpsr] | @tsv' b$n.json
  done
0	0x08000008	0x00000000	0x00000000	0x00000000	0x00000000	0x01000000
1	0x0800000a	0x00000000	0x00000000	0x00000000	0x00000000	0x01000000
2	0x0800000c	0x00000001	0x00000000	0x00000000	0x00000000	0x01000000
3	0x08000010	0x00000001	0x00000000	0x00000000	0x80000001	0x01000000
4	0x08000012	0x00000001	0x00000004	0x00000000	0x80000001	0x01000000
5	0x08000014	0x00000001	0x00000004	0x80000001	0x80000001	0x91000000
6	0x08000014	0x00000001	0x00000004	0x80000001	0x80000001	0x91000000
7	0x08000014	0x00000001	0x00000004	0x80000001	0x80000001	0x91000000
```

咱们对表读结果。第 3 步的 `add.w r4, r0, r1, lsl #2` 把 r4 装成了 0x80000001，xpsr 原封不动地停在 0x01000000，宽的形式压根没带设标志的后缀，标志就停在原地。第 4、5 步的两条 16 位指令走到了同一个答案，r3 也成了 0x80000001，可 adds 顺手把标志动了，xpsr 变成了 0x91000000。编程模型那一章讲 xPSR 逐位读法的那一页，这儿正好用得上：您把 0x91000000 逐位对过去，咱们读出 N 在第三十一位、V 在第二十八位，两位一起举了旗，0x7ffffffd 加 4 溢出了有符号正数的范围。

两边的差别咱们数得出来。答案是一样的，咱们对过表，r3 和 r4 都落在了 0x80000001 上。字节数咱们也算了，两条 16 位和一条 32 位在咱们手里都是 4 字节。不一样的是步数一条对两条、r2 有没有被占用、标志被动没动。桶形移位器真正的好处落在省步数、不动草稿寄存器、不惊动标志位这几样上，省字节的事反倒谈不上。

::: warning
捎带的移位不是在所有指令里都碰不到标志位。咱们例子里 add.w 没动标志，因为它不带设标志的后缀。可手册写了另一头，传送或逻辑指令里的内联移位操作本身就能产生进位，进位标志说不定就跟着咱们的移位量走。查标志类问题的时候，指令本身的后缀和捎带的移位这两头咱们都看一眼。
:::

gcc 比咱们勤快，下标的缩放、位的对齐，能捎带的绝不单花，所以反汇编里到处是它的身影。咱们读的时候认得出它是谁、知道移位量写在哪一格，就够了。

## 下一页欠条该还了

移位的事到这儿就摊完了。上一页咱们留在方括号里的那道 `lsl #2`，如今咱们知道它坐在桶形移位器上，是白送的。下一页[调用约定](./04-calling-convention)该还两张欠条了：led_on 的头一个参数凭什么走 r0，编程模型那一章的 work 拿 r0 当输入又当输出，分工表咱们在那儿摊开。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="3.3.3 Flexible second operand"
    quotes="Operand2 can be a: Constant / Register with optional shift || Shift is an optional shift to be applied to Rm. It can be one of: ASR #n / LSL #n / LSR #n / ROR #n / RRX"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="3.3.4 Shift operations"
    quotes="If you specify a shift, the shift is applied to the value in Rm, and the resulting 32-bit value is used by the instruction. However, the contents in the register Rm remains unchanged."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="3.4.3 LDR and STR, register offset"
    quotes="op{type}{cond} Rt, [Rn, Rm {, LSL #n}] || 'LSL #n' is an optional shift, with n in the range 0 to 3"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="3.3 Conditional execution"
    quotes="A carry occurs: As the result of an inline barrel shifter operation in a move or logical instruction"
  />
</ReferenceCard>
