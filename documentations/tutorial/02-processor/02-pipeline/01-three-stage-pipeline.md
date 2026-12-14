---
title: 三级流水线：三条指令同时在场
description: 取指、译码、执行三个工位怎么拼成 Cortex-M3 的流水线，预取单元的三词队列垫在哪，以及 CPU 怎么靠头半个字的高五位当场认出 16 位和 32 位指令。
chapter: 2
order: 1
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 三级流水线：三条指令同时在场

编程模型那一章收工的时候，单步表里给咱们留了几个没了结的问题，都跟取指令沾边：指令里读到的 PC，为什么比指令自己的地址多出了 4？跳转的代价，为什么比顺序执行的高？还有，CPU 拿什么当场认出一条指令是 2 字节还是 4 字节？咱们要回答它们，就得顺着取指令的路，一路走到处理器的深处，看看指令进来之后是怎么被加工的。这一页搭的就是这个机关。您看完这一页，就能说清两件事了：为什么流水线满队的时候一拍能完工一条指令，以及 CPU 靠头半个字的高五位，是怎么当场分辨 16 位和 32 位指令的。

PC 多出的那个 4，还有跳转罚下的拍数，都是流水线上带来的。咱们在这一页把流水线本身讲清楚，宽度分辨这一问当场就还给您。那个 4 的来历，下一页再正面算给您看。跳转罚下的拍数，到了讲跳转代价的那一页咱们再数给您看。

## 流水线把一条指令切成三个工位

流水线这个词咱们不陌生，借工厂里的传送带来理解一回就行。传送带上的分工咱们都见过：装零件的工位、拧螺丝的工位、做质检的工位，三样活各干各的，带上的半成品同时往前走，谁也不用等谁的活完工。处理器把同样的思路搬了进来，把一条指令的旅程切成了几段，给每段都配上了工位，指令从此成了挨个往前挪的半成品。Cortex-M3 切了三段，工位的名字咱们从《Cortex-M3 技术参考手册》（TRM，文档号 ARM DDI 0337E）的执行流水线一节里念给您听：头一个是取指（Fetch）的工位，接着轮到的是译码（Decode），最后压轴的是执行（Execute）<RefLink id="1" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, 1.4 Execution pipeline stages" />。

| 工位 | 干什么 |
| --- | --- |
| 取指 | 从指令存储器把编码读回来 |
| 译码 | 认出指令要干什么，访存地址在这拍就算出来，一部分跳转目标也在这拍送出 |
| 执行 | 算术逻辑单元出结果，乘除也在这，多拍的指令在这停 |

类比咱们用过就收，往下说的全是处理器自己的事。队伍装满的时候，咱们把在场的数一数就明白了：执行工位里的第 N 条正在干活，译码工位里的第 N+1 条在认码，取指工位里的第 N+2 条刚进门。三条指令就这么同时在场了，各占各的工位，所以每拍都有一条从执行工位走出去，也有一条新的从取指工位进来。咱们把这个节奏画成图：

```mermaid
flowchart LR
    F["取指工位<br/>第 N+2 条刚进门"] --> D["译码工位<br/>第 N+1 条在认码"]
    D --> E["执行工位<br/>第 N 条在干活"]
    E --> OUT["每拍完工一条"]
```

这套节奏是有前提的，前提就是每条指令都是一拍完工的活。可有些指令偏偏不是，咱们看 TRM 的指令时序表：除法 SDIV 和 UDIV 记的是 2 到 12 拍，什么时候走到了 12 拍，咱们得看被除数和除数差得有多远<RefLink id="2" preview="Cortex-M3 r1p1 TRM, Table 18-1 Instruction timings, Divide: 2-12 cycles" />。多寄存器加载 LDM 记的是 1 加 N 拍，N 是寄存器的个数，装满八个寄存器的话就是九拍<RefLink id="2" />。执行工位被这类指令占住了，后面的指令就只能停下来等它，一条条堵在了半路上。它在行话里的名字叫流水线停顿（stall），咱们往下就这么叫它。

这些拍数属于处理器内部的时序，咱们手里的模拟器是看不见它们的。它一条一条地执行指令，指令重叠的时序它没有建模，流水线停顿的时序它也没有建模。这件事咱们不空口说，到了讲跳转代价的那一页[跳转的代价](./03-branch-cost)，咱们让模拟器跑带跳转的程序、数它报的周期，跟 TRM 的表一对，它的边界当场就现了形。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读 DWT 的周期计数器读数就行。DWT 是 Cortex-M3 内核自带的调试部件，身上带一个数周期的计数器）。
要观察什么：咱们编一段反复执行除法的循环，数它跑完花的周期，再跟 TRM 时序表里除法的 2 到 12 拍对。
预期现象：咱们数出来的拍数应当落在 TRM 给的范围里，比模拟器报的步数要多。
手册依据：Cortex-M3 r1p1 TRM 的指令时序表，除法记的是 2 到 12 拍。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 取指这一头的专门部件：预取单元（PFU）

取指这一头还设了一个专门的部件，TRM 给它起的名字叫预取单元（Prefetch Unit），咱们下面就简称它 PFU。它的活计记在 TRM 的取指单元一节里，咱们挑要紧的三件念给您听。第一件活是按词来取指的，它一拍就能从内存系统拿回一个 4 字节的词。第二件活是排队的，它肚子里有一条三词深的队列，装得下三条 32 位的 Thumb-2 指令，也装得下六条 16 位的 Thumb 指令。第三件活是认指令的，它负责认出 32 位的 Thumb-2 编码，把两个半字拼成一条完整的指令，再交到流水线的手里<RefLink id="3" preview="Cortex-M3 r1p1 TRM, 1.5 Prefetch Unit" />。

三词深这个数咱们别硬背，它在咱们的板子上是有帮手的。内存系统那一章会专门讲 Flash 那头的预取缓冲区，咱们提前给您搭半句架子：预取缓冲区是板上一块小硬件，Flash 反应慢的时候，它替咱们抢在 CPU 催之前把指令取回来备着。咱们在这儿用得上它的一个本事：两块各 64 位的缓冲块替取指这一路把指令提前取回来，Flash 反应慢时缺的那几拍就不落在取指的头上了。板上的缓冲管的是 Flash 出一趟门慢的那半截，内核里的队列管的是流水线饿不饿的那半截。这两头咱们都得有，咱们顺序执行才供得上每拍一条的消耗。您要是还没读到那一章，咱们也不催您，位置给您留好了：[预取缓冲区：两块 64 位的垫子](../../03-memory/03-memory-physics/03-prefetch-buffer)。

PFU 干的活里有一件最值得咱们停下来看一眼，就是认出 32 位的指令，因为取指是按词拿的，一个词里可能装着两条 16 位的指令，也可能装着一条 32 位指令的头一半加下一条的头一半，所以判宽必须当场干完，流水线后头拿到的都得是拼好的完整指令。那它拿什么来判的呢？靠的就是头半个字的高五位，咱们下一节把这个规则验给您看。

## 头半个字的高五位：宽度当场见分晓

编程模型那一章的单步表里，第 5 到第 6 步 PC 从 0x0800004a 跳到了 0x0800004e，mrs 用的是 32 位编码、一步走了 4 字节，咱们当时说 CPU 看的是头半个字的最高几位。现在该兑现这个说法了。

规则的原典在 Armv7-M 架构手册的 Thumb 编码一章里，咱们原样转述给您：取指拿到的是半个字（16 位），判宽度看的是它第 15 到 11 位的高五位。高五位落在了 0b11101、0b11110、0b11111 三个值里的，它就是一条 32 位指令的头半个字，后面的半个字还得再取一趟。落在三个值之外的，它自己就是一条完整的 16 位指令<RefLink id="4" preview="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e, A5.1 Thumb instruction set encoding" />。换算成十进制就好记了，高五位是 29、30、31 的算 32 位。有个容易记反的例子：16 位的无条件 b 住在 0xE000 到 0xE7FF 这一段里，它的头半个字一开门就是 0xE 打头，看着像 32 位的门槛，其实它的高五位是 28，不在三个值的名单里，所以它反而是 16 位的。

规则光念一遍是不够的，咱们拿真指令流来验一验。验的办法是咱们自己写一个小程序，它认的规则只有一条：读半个字、判宽度、按结果前进 2 或者 4 字节，遇到 32 位的编码就再吞半个字。然后咱们看它走出来的每一步落点，跟 objdump（把固件反汇编成汇编的工具）认定的指令边界对不对得上。被验的代码不能有字面量池，因为池里的词是数据，它们可没有长得像指令的义务。所以咱们写的是一段纯指令的汇编，16 位和 32 位的编码都掺了一点，咱们把它存在 walk.s 里：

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
    movs  r0, #1           /* 16-bit */
    movs  r1, #2           /* 16-bit */
    adds  r2, r0, r1       /* 16-bit */
    subs  r3, r1, r0       /* 16-bit */
    mov.w r4, #0x1234      /* 32-bit */
    mrs   r5, apsr         /* 32-bit */
    ite   eq               /* 16-bit */
    moveq r6, #0x44        /* 16-bit */
    movne r7, #0x55        /* 16-bit */
    b     work             /* 16-bit, taken */
park:
    b     park             /* landing pad */
work:
    adds  r0, #1           /* 16-bit */
    bl    helper           /* 32-bit */
    b     park             /* 16-bit */
helper:
    adds  r1, #1           /* 16-bit */
    bx    lr               /* 16-bit */
```

向量表与链接脚本跟编程模型那一章的单步程序是一个路数的，链接脚本还是那八行的 f103.ld。笔者的工作目录是 /tmp/p12，您自己跑的话路径随意换：

```console
$ cd /tmp/p12
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o walk.o walk.s
$ arm-none-eabi-ld -T f103.ld -o walk.elf walk.o
$ arm-none-eabi-objdump -d walk.elf

walk.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	2001      	movs	r0, #1
 800000a:	2102      	movs	r1, #2
 800000c:	1842      	adds	r2, r0, r1
 800000e:	1a0b      	subs	r3, r1, r0
 8000010:	f241 2434 	movw	r4, #4660	@ 0x1234
 8000014:	f3ef 8500 	mrs	r5, CPSR
 8000018:	bf0c      	ite	eq
 800001a:	2644      	moveq	r6, #68	@ 0x44
 800001c:	2755      	movne	r7, #85	@ 0x55
 800001e:	e000      	b.n	8000022 <work>

08000020 <park>:
 8000020:	e7fe      	b.n	8000020 <park>

08000022 <work>:
 8000022:	3001      	adds	r0, #1
 8000024:	f000 f801 	bl	800002a <helper>
 8000028:	e7fa      	b.n	8000020 <park>

0800002a <helper>:
 800002a:	3101      	adds	r1, #1
 800002c:	4770      	bx	lr
```

咱们看编码那一栏：四个十六进制位的是 16 位，八个的是 32 位。movs 占的是一排四个位，movw、mrs、bl 占的是八个，b 反而只占了四个。gas（汇编器的本名，arm-none-eabi-as 就是它）把 mov.w 的立即数版编成了 movw，不过还是 32 位的编码，正合咱们的意。然后登场的是判宽程序，咱们把它存在 top5.c：

```c
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>

/* Thumb-2 width rule: bits[15:11] of the first halfword are
   0b11101 / 0b11110 / 0b11111 for a 32-bit instruction, else 16-bit. */
static int width32(uint16_t hw)
{
    unsigned top5 = (hw >> 11) & 0x1fu;
    return top5 == 0x1du || top5 == 0x1eu || top5 == 0x1fu;
}

static int do_walk(const char *bin, const char *start)
{
    FILE *f = fopen(bin, "rb");
    if (!f) {
        perror(bin);
        return 1;
    }
    uint32_t addr = (uint32_t)strtoul(start, NULL, 0);
    uint16_t hw;
    while (fread(&hw, 2, 1, f) == 1) {
        printf("%08x  %04x  top5=%u  %2d bytes\n",
               addr, hw, (hw >> 11) & 0x1fu, width32(hw) ? 4 : 2);
        if (width32(hw)) {
            uint16_t hw2;
            if (fread(&hw2, 2, 1, f) != 1) break;
            addr += 4u;
        } else {
            addr += 2u;
        }
    }
    fclose(f);
    return 0;
}

static int do_check(void)
{
    char line[1024];
    long n16 = 0, n32 = 0, bad = 0;
    while (fgets(line, sizeof line, stdin)) {
        char *t1 = strchr(line, '\t');
        if (!t1) continue;
        char *t2 = strchr(t1 + 1, '\t');
        if (!t2) continue;
        *t1 = 0;
        *t2 = 0;
        const char *tail = t2 + 1;
        if (strstr(tail, ".word") || strstr(tail, ".short")) continue;
        char enc[24];
        int n = 0;
        for (const char *p = t1 + 1; *p && n < 23; p++) {
            if (!isspace((unsigned char)*p)) enc[n++] = *p;
        }
        enc[n] = 0;
        if (n != 4 && n != 8) continue;
        char hwstr[5];
        memcpy(hwstr, enc, 4);
        hwstr[4] = 0;
        uint16_t hw = (uint16_t)strtoul(hwstr, NULL, 16);
        int by_encoding = (n == 8);
        int by_rule = width32(hw);
        if (by_encoding != by_rule) {
            printf("mismatch %s: encoding %s\n", line, enc);
            bad++;
        }
        if (by_encoding) n32++; else n16++;
    }
    printf("16-bit %ld, 32-bit %ld, mismatches %ld\n", n16, n32, bad);
    return bad != 0;
}

int main(int argc, char **argv)
{
    if (argc == 4 && strcmp(argv[1], "walk") == 0)
        return do_walk(argv[2], argv[3]);
    if (argc == 2 && strcmp(argv[1], "check") == 0)
        return do_check();
    fprintf(stderr, "usage: top5 walk <bin> <start> | top5 check < objdump\n");
    return 1;
}
```

walk 模式吃的是裸字节流和起始地址，check 模式吃的是 objdump 的输出，咱们拿它逐条核对。编译的活在开发电脑上干，用的是本机 gcc。咱们再用 objcopy 抠出 .text 的裸字节、从 0x08000008 开始走：

```console
$ gcc -Wall -Wextra -O2 -o top5 top5.c
$ arm-none-eabi-objcopy -O binary --only-section=.text walk.elf walk.text.bin
$ ./top5 walk walk.text.bin 0x08000008
08000008  2001  top5=4   2 bytes
0800000a  2102  top5=4   2 bytes
0800000c  1842  top5=3   2 bytes
0800000e  1a0b  top5=3   2 bytes
08000010  f241  top5=30   4 bytes
08000014  f3ef  top5=30   4 bytes
08000018  bf0c  top5=23   2 bytes
0800001a  2644  top5=4   2 bytes
0800001c  2755  top5=4   2 bytes
0800001e  e000  top5=28   2 bytes
08000020  e7fe  top5=28   2 bytes
08000022  3001  top5=6   2 bytes
08000024  f000  top5=30   4 bytes
08000028  e7fa  top5=28   2 bytes
0800002a  3101  top5=6   2 bytes
0800002c  4770  top5=8   2 bytes
```

表里的每一行是落点、头半个字、高五位的值、判出的宽度。咱们挑几行看：2001 的高五位是 4，f241 的是 30，e000 的是 28。32 位的开头全落在 30 上（29、30、31 都算数），16 位的谁都不在其中。最硬的核对是拿规则走出来的落点，跟 objdump 的指令地址逐行比：

```console
$ diff <(arm-none-eabi-objdump -d walk.elf | sed -n 's/^ *\([0-9a-f]*\):.*/\1/p' | sed 's/^0*//') \
       <(./top5 walk walk.text.bin 0x08000008 | cut -d' ' -f1 | sed 's/^0*//') \
  && echo WALK_MATCHES_OBJDUMP
WALK_MATCHES_OBJDUMP
```

咱们走出来的十六步跟 objdump 认的十六步对上了，连一步的差都没有，diff 的输出里一句话都没有。十六步的小样本咱们还嫌不够，咱们再拿黄金模板的真固件做全量核对。黄金模板是咱们仓库里 project/0_template 模板工程的名字，下一行命令里您还能见到它的路径。两千多字节的 .text，objdump 认出的每一条指令，咱们都拿规则逐条判了宽，再跟它实际印出来的编码宽度比。.word、.short 的行排除在外，里面住着的池子和垫字算不得指令：

```console
$ arm-none-eabi-objdump -d /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf | ./top5 check
16-bit 675, 32-bit 287, mismatches 0
```

对下来的 962 条指令里，16 位的有 675 条、32 位的有 287 条，咱们数下来的错报是零。真固件里的 32 位编码占了将近三成，而编译器天天在混着用两种宽度，规则一条不漏地全接住了。

咱们回过头来看的是谁在干这件事。TRM 说 PFU 的活里就包括认出 32 位指令，再把两个半字拼成一条完整的交进流水线<RefLink id="3" />。取指是按词拿的，一个词里可能装着两条 16 位、或者一条 32 位的头一半加下一条的头一半，所以判宽必须当场干完，流水线后头拿到的都是拼好的完整指令。编程模型那一章问的怎么抢在前头分辨，谜底就是这一句了：头半个字一到咱们手里，高五位当场就把宽度定了下来。

宽度认清楚了，这一章的下一站就顺了。既然取指抢在了执行的前头，指令里读到的 PC 就会带上一个偏移，那个 4 的来历，咱们在[读 PC 读到加 4](./02-pc-plus-four)里正面算给您看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.4 Execution pipeline stages"
    quotes="The following stages make up the pipeline: the Fetch stage, the Decode stage, the Execute stage."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 18-1 Instruction timings"
    quotes="Divide 32 2-12e SDIV and UDIV || Load-store Multiple 32 1+Nb STM, LDM, LDRD, and STRD"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.5 Prefetch Unit"
    quotes="The PFU fetches instructions from the memory system that can supply one word each cycle. The PFU buffers up to three word fetches in its FIFO. || Detect Thumb-2 instructions and present these as a single instruction word."
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2010"
    chapter="A5.1 Thumb instruction set encoding"
    quotes="If bits [15:11] of the halfword being decoded take any of the following values, the halfword is the first halfword of a 32-bit instruction: 0b11101, 0b11110, 0b11111. Otherwise, the halfword is a 16-bit instruction."
  />
</ReferenceCard>
