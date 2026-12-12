---
title: 三级流水线：取指抢在执行前头，PC 才多出那 4 字节
---

# 三级流水线：取指抢在执行前头，PC 才多出那 4 字节

编程模型那一篇收工的时候，单步表里留了三个问题：PC 的步子一步 2 字节一步 4 字节，CPU 自己是怎么抢在前头分辨的？跳转的代价为什么高，IT 块省的到底是什么？指令里读到的 PC，为什么比指令自己的地址多 4？这一章咱们把三个问题一起了结。路子还是那一篇收工时说好的：顺着取指令的路往处理器深处走，看流水线是怎么转的。寄存器组那一篇点的是家当，这一篇看的是家当怎么被一条流水线串起来干活。

仪器咱们照旧交代：模拟器用的还是 micro-forge，编译与反汇编用的还是 arm-none-eabi 那一套，本章贴的每段输出都是咱们真跑出来的。要新交代的是时序：流水线的周期数属于施工层，指令级的模拟器看不到这一层，咱们到讲跳转的一节会用真跑证明它看不到。所以周期的口径咱们只好从书里拿，咱们把翻书的分工在本章立成三层。头两层编程模型那一篇是分过工的：合同（ARMv7-M 架构手册）管的是软件能依赖什么，课程当教材翻的《Cortex-M3 权威指南》是它的教学消化版，讲的是设计。本章往施工层多问一层、添上的第三本书是 ARM 给这栋房子单独写的施工说明，它的书名是《Cortex-M3 技术参考手册》，咱们行话里叫它 TRM，周期数就记在它的指令时序一章。三层立好了，咱们问到哪一层就去翻哪一本。

## 三级流水线：三条指令同时在场，满队时一拍完工一条

流水线这个词咱们借工厂里的传送带理解一回：一个工位装零件、一个工位拧螺丝、一个工位做质检，带上的三个半成品同时往前走、谁也不用等谁完工。处理器把同样的思路搬了进来，把一条指令的旅程切成几段、给每段设一个工位，指令就成了挨个往前挪的半成品。Cortex-M3 切了三段，权威指南实现概览一章的说法很直白，说的就是取指、译码、执行。类比咱们用完就收、马上回到处理器本身，往下说的全是它自己的事。

| 工位 | 干什么 |
| --- | --- |
| 取指 | 从指令存储器把编码读回来 |
| 译码 | 认出指令要干什么，访存地址在这拍就算出来，一部分跳转目标也在这拍送出 |
| 执行 | 算术逻辑单元出结果，乘除也在这，多拍的指令在这停 |

等队伍装满了，数是这样算的：一拍完工一条。同一时刻在场的是三条指令，执行站里的第 N 条正在干活，译码站里的第 N+1 条认着码，取指站里的第 N+2 条刚进门。权威指南里提过这样的争议，有人把总线接口里的流水也算一级、凑成四级，可那一级在处理器的外头，内核自己认的就是三级。另外还有些指令是一拍完不成的，咱们看 TRM 的周期表：除法要花两到十二拍，多寄存器加载按寄存器的个数加拍，装八个寄存器的 ldm 就是九拍。执行站忙不过来的时候，后面的工位就只能停下来等，这就是行话说的流水线停顿（stall）。

取指这一头还专门设了个小机关，TRM 给它起的名字叫预取单元（Prefetch Unit，咱们下面就简称 PFU）。它的活计记在 TRM 的取指单元一节。取指是按词算的，它一拍能从内存系统拿到的就是一个 4 字节的词。它肚子里有一条三词深的队列，装得下三条 32 位的指令、或者六条 16 位的指令。它还得认出 Thumb-2 的 32 位指令，把两个半字拼成一条完整的指令再交进流水线。权威指南顺着补了个观察：绝大多数指令都用 16 位编码的程序里总线可能闲着，因为一个词就装下了两条指令，队列满了它就不再取了。咱们上一篇看着 PC 一步 2 字节地走，背后供给它的却是按词来的取指，这中间的换算咱们下一节正面看。

本节的数字全是施工层的，模拟器是一件也看不到的。它只会一条一条地执行指令，重叠、停顿、冲刷这一类的时序行为它一概没有建模，咱们待会儿拿快照里的 cycles 字段真跑对证。在那之前咱们能真跑的是另外两件事：指令的宽度怎么认、PC 的读数是多少，它们正好是上一篇三问里的两个。

## 头半个字的高五位：宽度是取指当场看出来的

上一篇的单步表里，第 5 到第 6 步 PC 从 0x0800004a 跳到了 0x0800004e，mrs 用的是 32 位编码、一步走 4 字节，咱们当时说 CPU 看的是头半个字的最高几位，现在该兑现了。

合同的原文写在 ARMv7-M 架构手册的编码一章，咱们原样转述：取指拿到的是半个字（16 位），咱们看它的第 15 到 11 位，是不是落在了 11101、11110、11111 里。落进去的就是 32 位指令的头半个字，后面的半个字还得再取一趟。没落进去的，它自己就是一条完整的 16 位指令。换成十进制就更好记了：高五位是 29、30、31 的算 32 位，是 28 的反而是 16 位。16 位的无条件 b 就住在 0xE000 到 0xE7FF 那一段，跟 32 位指令的起点 0xE800 只差一格。

规则光念一遍是不够的，咱们拿真指令流来验。验的办法是咱们写一个小程序，认的规则只有一条：读半个字、判宽度、按结果前进 2 或者 4 字节，遇到 32 位的编码就再吞半个字。然后看它走出来的每一步落点，跟 objdump 认定的指令边界对不对得上。被验的代码不能有字面量池，因为池里的词是数据、没有义务长得像指令。所以咱们写的是一段纯指令的汇编，16 位和 32 位的编码都掺了一点，咱们把它存在 walk.s 里：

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

向量表与链接脚本跟上一篇的 tour 一个路数，链接脚本还是那八行的 f103.ld。笔者的工作目录是 /tmp/p12，咱们自己跑的话路径随意换：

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

咱们走出来的十六步跟 objdump 认的十六步对上了，连一步的差都没有，diff 的输出里一句话都没有。十六步的小样本咱们还嫌不够，咱们再拿黄金模板的真固件做全量核对：两千多字节的 .text，objdump 认出的每条指令，咱们都拿规则逐条判了宽，再跟它实际印出来的编码宽度比。.word、.short 的行排除在外，里面住着的池子和垫字算不得指令：

```console
$ arm-none-eabi-objdump -d /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf | ./top5 check
16-bit 675, 32-bit 287, mismatches 0
```

对下来的 962 条指令里，16 位的有 675 条、32 位的有 287 条，咱们数下来的错报是零。真固件里的 32 位编码占了将近三成，这可是编译器天天在混着用的，规则一条不漏地全接住了。

咱们回过头看是谁在干这件事。TRM 说 PFU 的活里就包括认出 32 位指令，再把两个半字拼成一条完整的交进流水线。取指是按词拿的，一个词里可能装着两条 16 位、或者一条 32 位的头一半加下一条的头一半，所以判宽必须当场干完，流水线后头拿到的都是拼好的完整指令。上一篇问的怎么抢在前头分辨，谜底是头半个字一到手、高五位当场就把宽度定下来了。

## 读 PC 读到加 4：取指走在前头，合同把偏移写死

上一篇反汇编里的那行 `ldr r3, [pc, #8]` 站着机关：指令自己的住址是 0x08000060，读数的落点却是 0x0800006c，中间多出的正是 4。咱们现在正面回答：指令里读到的 PC 是自身地址加 4。

这个 4 的来历，咱们分两层说。施工层说的是：流水线的取指抢在执行前头，一条指令进执行站的时候，后面的指令早取进来了，读到的 PC 天然指向前方。合同层说的是：加多少不能看施工的心情，ARMv7-M 把它写死了，架构手册的伪代码里读 15 号寄存器，返回的是程序计数器加 4。权威指南还专门交代了这件事：不管 16 位、32 位的指令怎么混着用，读到的偏移都一样，为的就是让 Thumb 与 Thumb-2 的行为永远一致。

为什么偏偏是 4？老 ARM7 的故事帮咱们看清这不是随手定的。ARM7 家的流水同样分三级，可它跑的是定长 4 字节的 ARM 指令，一条指令走到执行站的时候，程序计数器已经被加了两次、每次 4 字节，所以 ARM 状态里读 PC 读到的是自身地址加 8。Thumb 的指令最短 2 字节，合同给 Thumb 定的读数是加 4。数字本身属于合同的条款。咱们写代码的时候，能依赖的只有合同里的条款，施工层的流水线爱怎么变就怎么变，反正轮不到咱们操心。合同与施工的分工，编程模型那一篇铺垫的正是这个。

咱们还得交代一个小变体：字面量加载（ldr 的 pc 相对形式）跟 adr、add、sub 带 pc 的编码，读的是对齐到 4 的 PC，在自身地址加 4 之后再把低两位清了零。咱们把读 PC 的指令全摆在 4 对齐的地址上，两条规则就重合了，读出来的正好是自身地址加 4。

取证程序咱们这么设计：一条 `mov r0, pc` 把最顺手的写法摆上桌，另一条 adr 特意用了零偏移，汇编器算出的偏移是 0，读出来的就是基址本身，PC 的读数直接现了形，咱们再加一 32 位一 16 位两条字面量加载。读 PC 的指令全部坐在 4 对齐的地址上，咱们把它存在 pcrd.s：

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

编译和反汇编的活照旧，地址咱们全标出来：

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

反汇编末尾那行 nop 是汇编器垫的：`.align 2` 把 .text 段的对齐抬到了 4，段尾就垫了条 nop 凑整。walk 的段对齐只有 2，就没有这个尾巴了。咱们在纸上把预言写死：住在 0x0800000c 的 adr 用了零偏移，r1 该出的数是 0x08000010。住在 0x08000010 的 ldr.w 基址加偏移是 0x14 加 8，r2 该捞到的是 0xFEEDFACE。住在 0x08000014 的 ldr 基址加偏移是 0x18 加 0，r3 该出的数是 0x0BADF00D。`mov r0, pc` 按合同的读数该是 0x0800000c。然后咱们还是用老一套：重跑、限定条数、拍快照，凑出八行的单步表：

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

咱们逐行验收，头一行就出了意外。第 1 步的 r0 是 0x08000008，`mov r0, pc` 把指令自己的地址原样搬了进来，少的正是那个 4。合同里的答案该是 0x0800000c，架构手册的伪代码写得明白，真芯片上是不会少的。这是模拟器没对齐合同的一处，咱们记进上一篇开的仪器册子：读 PC 的取证别走 mov 和 add 的路子，它们在模拟器里都少加了 4，addw、subw 的 32 位形式还把结果写错了寄存器。好在 adr 和两种字面量加载在模拟器里都算对了，咱们接着看。

第 3 步的 r1 是 0x08000010，adr 的加 4 分毫不差，读出来的 0x10 恰好是 four_ahead 的住址，也就是隔着一条 nop 的下一条指令。第 5 步的 r2 捞到了 0xFEEDFACE，第 6 步的 r3 捞到了 0x0BADF00D，两条字面量加载全中了。宽度从 16 位换到了 32 位，偏移倒是纹丝不动，权威指南说的那个常数，咱们两种宽度都亲手摸到了。上一篇那行 0x08000060 的 ldr 也对上榫了：0x60 加 4 再加 8 的算式，落点正是 0x6c 的字面量池。

## 跳转的代价：作废重取，补队的 P 拍

顺序取着的指令突然要换地方了，前面取好的、译到一半的怎么办？咱们只好作废。权威指南的说法很直白：跳转执行的时候流水线就被冲刷（flush 是行话，说的就是作废重来），处理器就得从跳转的目标重新取指、把队伍重新装满。补队要付的开销，TRM 的周期表记作 P（pipeline reload），分支本身花的拍数记作 1+P。咱们把几种情况列清楚：

| 分支的样子 | TRM 的周期数 |
| --- | --- |
| 条件分支没跳 | 1 拍，跟普通指令一样 |
| 跳了，目标由立即数算出（b、bl、bcc） | 2 拍：1 拍执行加 1 拍补队 |
| 跳了，目标装在寄存器里（bx、blx） | 3 拍：1 拍执行加 2 拍补队 |

表外的小字也值得咱们念一念：跳转的目标要是没对齐的 32 位指令，补队的路就得更长，访问慢一些的内存也一样。跳转还会顺手往代码总线上发了个提示（branch hint），跑得慢的内存系统能提前预载目标。IT 块省的就是这 P 拍。上一篇咱们看到没执行的 movne 照样占着流水位置、PC 照样前进，它的代价是零冲刷：条件失败的指令只是不提交结果，队伍的节奏一点没断。TRM 的周期表给 IT 记的数是 0 到 1 拍，因为 IT 指令是可以被折叠的（fold）、一拍都不用占。内核自带的调试部件 DWT（Data Watchpoint and Trace）里还专门备了个折叠计数器，数的就是被折叠掉的指令。它跟真板上测周期要用的周期计数器，是同一个部件里的两件东西，到调试系统那一章咱们正面讲。权威指南在高级编程特性一章里也建议过：拿 IT 块去替跳过几条指令的小分支，能省下的就是这几拍。

那 M3 有分支预测吗？大核身上带历史表、越用越准的预测器，这颗内核是没有的。TRM 在取指单元一节里写的替代品，咱们挨个看。头一样是分支目标的前送：PC 加立即数的跳转、还有拿 LR 当目标的 bx lr，目标地址提前至少一拍就发到了总线上，短函数的返回因此占便宜。另一样是条件分支的固定投机：按会跳的样子把目标地址递出去、占一个取指槽，条件的结果从执行站送回来再验收，猜错了多付一拍停顿，因为有三词深的取指队列垫着底。大核的预测器是从历史里学出来的，M3 的猜法是写死的，跟学出来的那套是两码事。还有一样就是刚才的 IT 折叠。

时序的周期数，模拟器能不能替咱们数？咱们真跑对证。头一段用的就是刚才的 walk.elf，咱们让它跑九步、停在 b work 之前、九条指令零跳转。第二段咱们编一个三指令的小圈，一圈是两条运算加一条跳回自己的 b，向量表和链接脚本用的还是老一套，咱们只贴新货色：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o brloop.o brloop.s
$ arm-none-eabi-ld -T f103.ld -o brloop.elf brloop.o
$ arm-none-eabi-objdump -d brloop.elf

brloop.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	2001      	movs	r0, #1
 800000a:	3001      	adds	r0, #1
 800000c:	e7fc      	b.n	8000008 <Reset_Handler>
```

然后咱们各跑各的，看快照里的 cycles：

```console
$ /home/charliechen/micro-forge/build/micro-forge run walk.elf \
    --max-steps 9 --snapshot-json walk_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → walk_snap.json
$ jq '{pc: .cpu.pc, cycles: .run.cycles}' walk_snap.json
{
  "pc": "0x0800001e",
  "cycles": 9
}
$ /home/charliechen/micro-forge/build/micro-forge run brloop.elf \
    --max-steps 3000 --snapshot-json brloop_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → brloop_snap.json
$ jq '{pc: .cpu.pc, cycles: .run.cycles}' brloop_snap.json
{
  "pc": "0x08000008",
  "cycles": 3000
}
```

九条顺序指令的 cycles 是 9。三千条带一千次跳转的指令，cycles 给的还是 3000，一条指令记的就是一拍、一千次跳转也没多收一拍。咱们拿 TRM 的表手算第二段：movs 一拍、adds 一拍、跳了的 b 两拍，每圈的花费是四拍，一千圈就是 4000 拍了。模拟器给的 3000 恰好等于指令的条数，它数出来的其实是步数，周期它是压根没数的。异常入栈这类真芯片上十几拍的活，它也只记了一拍。所以本章所有的周期数都是 TRM 口径，模拟器在这一层是盲的，这个边界咱们认下了。上一篇跑黄金模板的五十万步、cycles 恰好也是五十万，当时咱们没多想，现在知道了，那数出来的也是步数。真板上的代价还要更高：TRM 的表是零等待的理想口径，F103 的 Flash 在 64 MHz 下要插等待拍，多出来的开销到内存系统那一章咱们再算。

## LR 的末位 1：指令集状态跟着地址一起走

咱们在编程模型那一篇里数过奇数地址的三次露面：向量表第二词、work 的函数指针、blx 写进 LR 的返回地址，谜底也揭了，末位标记的是指令集。这一篇补上机制层的为什么：标签是怎么被用掉的。

咱们从一次跳转的内部看。bx 把寄存器的值装进 PC 的时候，硬件干的不止搬地址这一件事，架构手册的伪代码（BXWritePC）写得很清楚：值的 bit0 被装进 EPSR 的 T 位，剥掉 bit0 的地址按半字对齐跳过去。装进 T 位的是 1，后面就按 Thumb 解码了。装进 T 位的要是 0，按架构手册的条文，执行指令的时候就会触发 INVSTATE UsageFault，目标处的指令还没执行，程序直接就进了异常。

为什么状态要跟着地址走？因为译码的工位拿到头半个字的时候、得知道该用哪张码表去翻。ARM 家的历史上并排有过两套指令集，同一串字节按两套码表翻出来的是两个意思，光有地址是不够的，还得带上用哪套的标记。M3 只实现了一张 Thumb 码表，ARM 态是压根不存在的，所以 bit0 = 1 是唯一合法的值。bit0 也从来不是真的地址位：架构手册写明了所有取指必须半字对齐、地址永远是偶数，腾出来的末位正好当标签用。读标签的这一类跳转，架构手册的行话叫 interworking，说的是跨指令集跳转的门道，咱们按白话就叫读标签。名单咱们整理成表：

| 指令 | 对 bit0 的态度 |
| --- | --- |
| bx、blx（寄存器形式） | 读，装进 T 位 |
| ldr 装 PC、pop、ldm 带 PC | 读，装进 T 位 |
| b、b\<cond\>、cbz、cbnz | 不读，目标由立即数偏移算出，没有标签可读 |
| 16 位 add、mov 写 PC | 不读，bit0 被忽略 |

口径上咱们再补一点：32 位的 b.w 跟 16 位的 b 一个脾气，tbb、tbh 也是不读的。add、mov 想用 32 位的形式写 PC，架构把它定成了无法预测的，咱们别指望它。

LR 必须带 1 的答案就在表里：bx lr 走的是回家的路，而 bx 读标签。bl 的伪代码把话写死了：LR = 下一条指令的地址，末位是强制置 1 的。咱们上模拟器对个数，blmark.s 的正文只有五行，向量表就不贴了：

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

反汇编里的 bl 住在 0x0800000a，它后面紧跟的 park 在 0x0800000e。合同说的 LR 该是 0x0800000f，末位是强制置 1 的，模拟器给的是 0x0800000e，那个 1 是没写上的。咱们再验另一半：目标末位是 0 的时候，咱们看看模拟器拦不拦。evenbx.s 的机关在源码里，target 这个标号是故意不标 .thumb_func 的，字面量池里存的就是它的裸地址：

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

咱们把两边对起来读。字面量池 0x0800014 存的是 0x0800000e，末位落了个 0，r0 原样读了进去。真跑的结果：模拟器照样跳了过去，target 里的 movs 老老实实执行了，r2 装上了 0x5a，PC 最后停在了 park。合同说的真芯片行为是 INVSTATE UsageFault，程序就停在异常里出不来了。咱们把两半合起来看：模拟器写下的 LR 不带标签，验目标的时候也不查标签，两头都是松的，所以偶数的 LR 在模拟器里能顺顺当当回家，真芯片上是当场停机的。上一篇叮嘱咱们别依赖它兜底，这一篇咱们把边界真跑看见了，仪器册子记上了两行。奇数的另一半也一直在场：上一篇 tick 快照里的 EXC_RETURN 0xfffffff9、末位同样是 1，异常返回走的也是这套机关，到异常与中断那一章咱们再把它拆细。

## 顺序执行与写缓冲：完工排着队，写数慢半拍

三个问题都了结了，咱们还剩最后一问：M3 乱序吗？咱们答得干脆：不乱。TRM 对执行站的描述是一条单流水（single pipeline），一拍发射一条、按程序的次序完工，大核一次抓一把指令、操作数齐了就乱序开干的引擎，咱们这颗内核是没有的。可它留了一手小戏法，让顺序执行的它看起来像提前完工了写。

TRM 的指令时序一章里有句显眼的话：`str rx, [ry, #imm]` 恒 1 拍。写内存怎么会跟寄存器运算一样快？机关咱们在 TRM 的解释里找：地址在头一拍生成，写数这件事跟下一条指令的执行同拍进行。也就是说 str 从流水线完工的时候，数据其实还在路上。真正接住它的是写缓冲：往 D-Code 和 System 总线上的缓冲写，走的是一个一入口的写缓冲，缓冲满了，后续的总线访问就得停下来等它排空。DMB、DSB 两条屏障指令的职责之一，就是等写缓冲排干净了再放行后面的指令。

所以顺序执行说的是完工的次序，落地的时刻是另一回事：指令是一条一条按次序完工的，写数却被写缓冲往后挪了半拍，活儿报完了、货还欠在半路上。咱们单看一个地址的读写感觉不到它，可两个动作要在总线上一前一后地发生时，就不能靠感觉了。屏障什么时候必须上的官司，咱们记在心里，等真被写缓冲咬到的场景冒出来了，咱们再回来算它。模拟器在写缓冲这一层同样是看不见的，它眼里的一条 str 就是一拍，跟它数 cycles 的口径正好一致。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题：

- 流水线满队时为什么一拍完工一条？除法、多寄存器加载这类多拍的指令，会让谁停下来？
- 头半个字的哪几位决定指令宽度？三种 32 位的取值各是什么，0xE000 开头的 b 为什么反而是 16 位？
- 指令读 PC 读到的是什么？字面量加载在此基础上还多做一步什么？模拟器里 `mov r0, pc` 读到的是什么、差在哪？
- 一条没跳的条件分支、一条跳了的 b、一条跳了的 bx，TRM 给的周期数各是多少？P 拍花在哪了？
- 哪些指令读 bit0 装进 T 位、哪些不读？LR 的末位 1 是谁写进去的，为什么必须带？
- M3 乱序吗？写缓冲制造的假象是什么，缓冲满了会怎样？

然后咱们动三次手。头一件：把 walk.s 里的 `movs r0, #1` 换成 `add.w r0, r1, #2`，在纸上画一遍新的边界表，咱们重编重跑 top5 walk 再对答案。第二件：把 pcrd.s 两条字面量加载的偏移各改一下（比如 #8 改 #4、#0 改 #4），在纸上重算 r2、r3 的预言再跑。第三件：给 evenbx.s 的 target 补上 .thumb_func，咱们重跑一遍，等末位的 1 回来，咱们再看看模拟器是不是一切照旧。哪一问答不上来的话，咱们就翻回上面相应的段落再读一遍，问题跟小节是一一对应的。

::: tip 三层验证
- 🖥 电脑：判宽规则咱们用本机 gcc 写的 top5 在开发电脑上真验，咱们走出的十六步跟 objdump 认的十六步逐行一致，黄金固件的 962 条指令零错报。
- 🔬 模拟器：本章的主验证层。PC 读数的单步表、cycles 的核对、bl 的 LR、偶数目标的 bx，咱们全在 micro-forge 里真跑，快照即证据，模拟器看不见的时序层咱们也真跑证明了。
- 🔌 真板：跳转的 P 拍、IT 折叠的零拍、写缓冲的半拍，这些施工层的数字咱们得拿板子配 DWT 周期计数器才能实测，调试系统那一章开工。
:::

---

处理器本体的第二篇到这就收工了。三个悬念都有了着落：宽度看的是头半个字的高五位，跳转付的是作废重取的 P 拍，读 PC 多出的 4 是合同写死的取指提前量。LR 的末位 1 也从机关升成了机制：指令集的状态跟着地址一起走，bx 验的就是它。仪器册子添了新行，模拟器在时序层是盲的这件事，咱们是真跑认下的。下一篇咱们把流水线上跑的指令逐条认清：ARM 汇编那一篇要开讲的是指令清单和寻址方式，桶形移位器的课也排在那一篇，编程模型那一篇欠下的 r0 传参分工由调用约定来兑现。咱们要到那一篇学的手艺就是：读得懂反汇编、写得出小函数。咱们下一章见。
