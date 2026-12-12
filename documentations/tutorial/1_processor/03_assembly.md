---
title: ARM 汇编上手：读得懂反汇编，写得出小函数
---

# ARM 汇编上手：读得懂反汇编，写得出小函数

流水线那一篇收工的时候，预告已经写好了：指令清单和寻址方式在这一篇开讲，桶形移位器的课也排在这里，编程模型那一篇欠下的 r0 传参分工由调用约定来兑现，咱们要练的手艺还是那两门，就是流水线那一篇收尾时说的“读得懂反汇编、写得出小函数”。这一篇咱们就把预告一件件办掉。处理器本体走到了第三篇，前两篇一篇清点家当、一篇看家当怎么转，这一篇咱们听它说话：指令就是这颗处理器的词汇表，词汇表认清了，反汇编和启动文件就从天书降成了可以朗读的文本。

仪器咱们照旧交代：模拟器还是 micro-forge，编译与反汇编用的还是 arm-none-eabi 那一套，本章贴的每段输出都是真跑出来的。取证的手法沿用前两篇：从复位重跑、`--max-steps` 限定条数、`--snapshot-json` 拍快照，快照连拍就成了咱们的单步表。笔者的工作目录是 /tmp/p13，咱们自己跑的话路径随意换，链接脚本用的还是那八行的 f103.ld。

立场咱们摆在开头。汇编在咱们这门课里的用途是读：读反汇编、读启动文件、读编译器生成的东西。写的场合也真有，写的是小段：一两个函数、几行初始化。咱们不拿汇编写程序，C 干得好的活不抢。所以本章的验收标准不在背下多少条指令，在咱们要交的两件活上：翻开一段反汇编能顺着读下来，需要的时候能亲手写出一个从 C 调用的小函数。

咱们手里还压着两张欠条，付清的日子就定在这一篇。C 语言的硬件侧面那一章看 led_on 的反汇编时说过，头一个参数走的是 r0，细的留给了处理器本体。编程模型那一篇的 work 拿 r0 当输入又当输出，具体的分工同样欠着。调用约定一节咱们把整张分工表摊开，两张欠条一次结清了。

## 指令地图：962 条真固件指令里，只数出 44 个名字

架构手册的指令章节一翻开就是几百个条目，密密麻麻的样子能把新手吓退。咱们换个路子：手册不背，咱们去数真代码。黄金模板的固件是现成的样本，流水线那一篇咱们拿它核过指令宽度，962 条是一条条数过来的。这一篇咱们换个问法：这 962 条里，究竟出现了多少个不同的指令名字？

地图咱们顺手立起来，按指令干的活分四类。数据处理是在寄存器里算的：搬数、加减、比较、位运算、移位都算。访存是跟内存打交道的：load/store 架构的纪律编程模型那一篇认过，算的活只在寄存器之间做，内存里的数要经访存指令搬进来、算完再送回去，这一类就是干搬运的。分支是换 PC 的：b 一家、bl、bx 这些。剩下的都归杂项：nop 管的是占位，it 管的是条件排班，mrs 和 msr 读写的是特殊寄存器。it 和 nop 的家在编码表里恰好挨着，0xBF 打头的那一带就是它们的小区。

地图立好了，咱们拿真固件来对名单。objdump 的输出里地址、编码、助记符各占一列，中间隔的是制表符，咱们用 awk 抠出助记符那一列，把 .w、.n 的宽度后缀并掉（w 标 32 位的宽形式，n 标 16 位的窄形式），再照出现的次数排序：

```console
$ arm-none-eabi-objdump -d /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    | awk -F'\t' 'NF >= 3 && $3 !~ /^\./ {print $3}' \
    | awk '{print $1}' | sed 's/\.[wn]$//' | sort | uniq -c | sort -rn | head -12
    219 ldr
     68 cmp
     66 str
     53 mov
     50 b
     48 bl
     37 movs
     37 lsls
     35 beq
     26 add
     25 bic
     24 orr
```

objdump 印出来的原始名字一共 77 个，beq 和 beq.w、b 和 b.n 这类宽窄写法各算各的。命令里的 sed 把宽度后缀并掉，名字就降到了 62 个，咱们看名单还能看出几路分家：beq 和 b 差一个条件后缀，movs 和 mov 差一个设标志的后缀，ldrb 与 ldr 差的是访问宽度，it 名下也还挂着 ite 这样的排班写法。咱们把条件后缀也并回本体（beq 并进 b、orrne 并进 orr）数到底，962 条指令里剩下的只有 44 个名字，集中度也更扎眼了。并完重排的前十名咱们数了出来，ldr 219、b 157、str 68、cmp 68 占住了前排，mov 58、bl 48、movs 37、lsls 37 跟在了后面，剩下的名额归 bic 28 和 add 27，十个名字盖住了 747 条，占了将近八成。747 与上面 head -12 的名次不是同一个口径。head -12 是宽度并掉、条件未并的名单，它的前十合计只有 639。b 一家的 157 是把可见的 50 加上 beq 35 和它身后没进前十的条件亲戚并出来的，咱们自己跑一遍不带 head 的管线就能复算。读反汇编的底气就是从这来的：背几百条手册条目是一件事，认熟一小把高频的名字是另一件事，咱们练的是后一件。

四类各自的分量，咱们拿同一份脚本数了出来：

| 类 | 干的活 | 条数 | 占比 |
| --- | --- | --- | --- |
| 数据处理 | 搬数、算术、比较、位运算、移位 | 388 | 40% |
| 访存 | 内存与寄存器之间搬 | 326 | 34% |
| 分支 | 换 PC 的路 | 230 | 24% |
| 杂项 | 占位、排班、读写特殊寄存器 | 18 | 2% |

访存加数据处理占了七成多，这颗内核的日子就是搬数和算数。下面咱们把速查名单立起来，新面孔配上本章的真代码，老朋友咱们标上出身。名单咱们按助记符的本体来数，movs 这类设标志的变体、.w 这类宽度变体、beq 这类条件变体都并进本体，收下来是 25 行的表、27 个名字。半字的 ldrh、双字的 ldrd 这类变体名单外还有，咱们见到了认得就行，M4 才有的 DSP 指令咱们这颗内核压根没有。

咱们把数据处理的名次摆头一张，算的活全在寄存器里，mov 的老家在编程模型那一篇的 tour.s，add、sub、cmp 的戏份都排在本章：

| 指令 | 干什么 | 咱们在哪见过 |
| --- | --- | --- |
| mov（movs、mov.w） | 搬数、装立即数 | 编程模型那一篇的 tour.s |
| add（adds、add.w） | 加法 | 本章的 addr.s |
| sub（subs、sub.w） | 减法 | 本章后文 strlen 例子里 main 的序幕 |
| cmp | 相减只设标志，结果丢掉 | 本章的 my_strlen |
| and（ands） | 按位与 | 黄金模板的 main |
| orr（orrs） | 按位或 | 黄金模板的 main |
| bic（bics） | 位清除，掩码取反再与 | 黄金模板的 HAL 代码 |
| tst | 按位与只留标志，位测试版 | 黄金模板的 HAL 代码 |
| lsl（lsls，lsr 同理） | 左移 | 本章的 bshift.s |

第二张是访存的名次，ldr 以 219 条稳坐全固件指令的出场王，这一桌咱们马上用一整节的单步表伺候：

| 指令 | 干什么 | 咱们在哪见过 |
| --- | --- | --- |
| ldr | 从内存读一个词进寄存器 | 本章处处 |
| ldrb | 读一个字节，高位补零 | 本章的 my_strlen |
| str | 往内存写一个词 | 本章处处 |
| strb | 写一个字节 | 黄金模板的 HAL 代码 |
| ldm | 一口气读一串寄存器 | 本章的 addr.s |
| stm | 一口气写一串寄存器 | 本章的 addr.s |
| push | stmdb sp! 的别名，压栈 | 本章的 my_strlen |
| pop | ldmia sp! 的别名，出栈 | 本章的 my_strlen |

push 是 stmdb 的别名，这件事不用笔者多嘴，编码替咱们背了书：`push {r4, lr}` 与 `stmdb sp!, {r4, lr}` 汇编出来是同一个编码 b510，`pop {r4, pc}` 与 `ldmia sp!, {r4, pc}` 汇编出来的编码同样是 bd10。咱们在开发电脑上真编过对照，差了半个字都算咱们输。

分支的条件族全姓 b。咱们并掉条件后缀再数，b 一家在固件里占了 157 条，是分支里的大户：

| 指令 | 干什么 | 咱们在哪见过 |
| --- | --- | --- |
| b（beq、bne、bcc 条件族） | 跳走，条件族看标志 | 每段程序的 park 循环 |
| bl | 跳走并把回家的路写进 LR | 本章的 Reset_Handler |
| bx | 读着 LR 的标签回家 | 编程模型那一篇的 work |
| blx | 带链接的寄存器跳转 | 编程模型那一篇的 tour.s |
| cbz、cbnz | 为零或非零则跳 | cbz 在 C 语言那一章，cbnz 在黄金模板那一章 |

杂项的名次最薄，962 条里它只占了 18 条，mrs 和 msr 咱们在编程模型那一篇切换 PSP 的 psp.s 里刚用过：

| 指令 | 干什么 | 咱们在哪见过 |
| --- | --- | --- |
| nop | 占位，什么也不干 | 流水线那一篇的 pcrd.s |
| it（ite 排班族） | 条件执行的排班表 | 编程模型那一篇专讲过 |
| mrs、msr | 读写 xPSR、CONTROL 这些特殊寄存器 | 编程模型那一篇的 psp.s |

出处列的口径咱们再交代一层：写正文篇章的（cbz、cbnz、tour.s、psp.s 这些）回翻那一篇的贴文就能见。写黄金模板的几格（and、orr、bic、tst、strb）正文的贴文里没有，它们住在黄金模板固件的反汇编里，咱们拿 objdump -d 翻固件的 STM32F1.elf，grep 指令名就能翻到它们的住处，后文引到的 mov.w ip 和 HAL_InitTick 的 push 也是同一条翻法。

## 寻址方式：地址由访存指令当场算出来

速查名单里访存的那一桌，真正的门道藏在方括号里。C 语言的硬件侧面那一章咱们见过最朴素的一副：`str r3, [r0, #16]`，基址加的是一个立即数偏移，led_on 就靠它把值写进了 BSRR。方括号里其实住着一整套给地址的办法，咱们写一段程序把常用的样式全摆出来，咱们再补一段单步表逐行看。源码咱们存在 addr.s：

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

向量表还是两行的极简版，`ldr r1, =0x20000100` 把咱们带到 SRAM 里一块干净的草稿地。编译链接的活照旧，反汇编咱们全贴出来，编码一栏的字数后面有用：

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

咱们把方括号里的给法整理成表，每一行都出自咱们刚贴的这段真代码：

| 给法 | 一行实例 | 出自 |
| --- | --- | --- |
| 立即数 | `movs r2, #0x11` | 操作数本身就是数 |
| 寄存器 | `mov.w r10, r1` | 操作数是寄存器里的值 |
| 立即数偏移 | `str r2, [r1, #4]` | 基址加常数 |
| 寄存器偏移 | `ldr r5, [r1, r3]` | 基址加寄存器 |
| 缩放的寄存器偏移 | `ldr r7, [r1, r6, lsl #2]` | 基址加左移过的寄存器 |
| 前索引写回 | `ldr r4, [r1, #8]!` | 加完偏移再写回 r1 |
| 后索引 | `ldr r5, [r1], #4` | 访存完再走偏移并写回 |
| PC 相对 | `ldr r1, [pc, #56]` | 字面量池的取货口 |

表里只有头两行说的不是访存，它们交代的是操作数本身的来路，剩下的全是方括号里的门道。然后咱们看单步表，做法还是老一套的配方，咱们每次重跑、限定条数、拍快照，jq 抠出咱们关心的几列：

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

咱们顺着 r1 这一列看写回。第 1 步之后的 r1 是 0x20000100，往后七步它纹丝不动：立即数偏移和寄存器偏移都只算地址，不碰咱们的基址。第 9 步它跳到了 0x20000108，干活的正是前索引写回：偏移当场加上，r1 顺手改成了新值。第 10 步又走到了 0x2000010c，后索引的活是访存完再走偏移，同样把 r1 写了回去。两种写回的分界就在叹号和位置上：叹号在前是算完再取，偏移在后是取完了再算。往后的 stm 和 ldm 都不带叹号，r1 就停在 0x2000010c 不动了。第 13 步把 0x44 装进了 r4 当第三份载荷，第 14 步的 stm 把三个词写了出去，第 15 步的 ldm 又把它们读回来（r5、r6、r7 装上 0x22、0x33、0x44），基址从头到尾清清白白的。要是带上了叹号，r1 会走掉整整 12 字节的距离。不带叹号的写法也不是白来的：16 位的多寄存器形式天生就带写回，不带写回的反而要 32 位编码，反汇编里 e881、e891 的八位编码就是这么来的。

编码那一栏咱们还有话要说。立即数偏移、寄存器偏移用的都是四个十六进制位的 16 位编码，越往后花样越多：缩放偏移、两种写回、无写回的多寄存器，用的全是八位的 32 位编码。指令想干的活越精细，用的编码也就越宽，这个规律咱们在反汇编里随处可以对着验。

编程模型那一篇还欠着咱们一位旧相识：R8 到 R12 五位，说好到 32 位编码密集的代码里再见。addr.s 的尾巴上就是见面礼，`mov.w r8, #0x55`、`add.w r9, r8, r8`、`mov.w r10, r1`、`ldr.w r11, [r10]` 四条用的全是 32 位编码，表里第 17 步的 r9 装上了 0xaa、第 19 步的 r11 捞回了 0x22，动作都跟咱们安排的一样。16 位的编码也不是全够不着它们，`mov r8, r1`、`add r8, r1` 这样的窄形式就够得着（编码 4688 与 4488），但像装立即数、当访存基址、带移位这样的活，高寄存器就只能走 32 位的编码。

反汇编里还有一层咱们要认的别名：objdump 把 r10 印成 sl，r11 的印法是 fp，r12 的印法是 ip。ARM 文档给这几位起了历史名字，r12 的 ip 全称是 intra-procedure-call scratch，调用过程之间可以随便使的草稿寄存器，黄金模板的 main 里那句 `mov.w ip, #1` 用的就是它。咱们读反汇编时见到 sl、fp、ip 别慌，它们就是 r10、r11、r12 的别名，本章的表格里咱们统一用编号叫。

`ldr r1, =0x20000100` 这行也把一位老朋友带回了咱们的视野：汇编器把它编成了 PC 相对的字面量加载，常数 0x20000100 就存在 .text 的尾巴上（反汇编末行那个 .word），C 语言的硬件侧面那一章咱们认过、编程模型那一篇又认过，到了这一章它就是日常。

## 桶形移位器：移位捎在指令里，不另花一条指令

上一节的缩放偏移里，咱们还留了一件礼物没摊开。`ldr r7, [r1, r6, lsl #2]` 的方括号里，第二个操作数自带了一道左移。它不是访存指令的特权，ARM 的数据处理指令普遍有这么一个进料口，它的行话名字叫桶形移位器，说的是第二个操作数在进 ALU 的路上可以顺道过一道移位，移位的活不用另花一条指令。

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

get 和 put 各自用一条指令就收了工：`ldr.w r0, [r0, r1, lsl #2]` 和 `str.w r2, [r0, r1, lsl #2]`。咱们天天写的 a[i]，落到指令就是一条带缩放的访存，基址 a 住进了 r0、下标 i 住进了 r1，乘四的放大白送在指令里，int 的四字节宽度就体现在移位量 2 上。set_bit 是另一种形态的移位，1u 左移 n 的 n 是变量，gcc 用了 16 位的 `lsls r3, r1`，那是移位量装在寄存器里的窄形式，最后再把结果 orr 拼了回去。C 语言那一章的 SET_BIT 宏，落到底层就是它的样子。

咱们自己写汇编，把捎移位的写法和单花一条的写法摆在一起对比。源码咱们存在 bshift.s，选的数故意挑了会溢出的 0x7ffffffd，为的就是让标志位说话：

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

咱们对表读结果。第 3 步的 `add.w r4, r0, r1, lsl #2` 把 r4 装成了 0x80000001，xpsr 原封不动地停在 0x01000000，宽的形式压根不碰标志。第 4、5 步的两条 16 位走到了同一个答案，r3 也成了 0x80000001，可 adds 顺手把标志动了，xpsr 变成了 0x91000000：N 和 V 一起举了旗，0x7ffffffd 加 4 溢出了有符号的正数范围，编程模型那一篇教的逐位读法在这里派上了用场。

两边的差别咱们数得出：答案一样（r3、r4 同是 0x80000001），字节也是一样的（两条 16 位与一条 32 位都是 4 字节），不一样的是步数一条对两条、r2 有没有被占用、标志被动没动。桶形移位器真正的好处落在省步数、不动草稿寄存器、不惊动标志位这几样上，省字节的事反倒谈不上。gcc 比咱们勤快，下标的缩放、位的对齐，能捎带的绝不单花，所以反汇编里到处是它的身影，咱们认得就行。

## 调用约定：参数走 r0 到 r3，r4 是借来的

一段 C 和一段汇编碰上要互相调用的场合，两边得讲好的东西不少：参数放在哪、返回值放在哪、哪些寄存器归谁保存。这套约定的正名叫 AAPCS（全称 Procedure Call Standard for the ARM Architecture），咱们直译成 ARM 家的过程调用标准。编译器按它的意思生成代码，咱们手写的函数也得按它办事，谁要是失了约，bug 就藏在谁的代码里等着下一次调用发作。

这套约定一句话咱们装得下：参数从 r0 起按座次传，返回值走的还是 r0 的座，r4 到 r11 是被调方要原样归还的，别的随便用。分工表咱们摆开是这样：

| 寄存器 | 身份 | 保存责任在谁 |
| --- | --- | --- |
| r0 到 r3 | 参数与返回值的座次（a1 到 a4） | 调用方，被调方可以随便改 |
| r4 到 r11 | 被调方的自留地（v1 到 v8） | 被调方，动了就要还原 |
| r12（ip） | 调用之间的草稿 | 调用方 |
| r13 到 r15 | sp、lr、pc 三个专职 | 编程模型那一篇认过 |

表里括号中的 a1 到 a4、v1 到 v8 是 AAPCS 文档给这几位起的别名记法，a 打头的是参数座，v 打头的是自留地，咱们正文里照旧用编号叫。

约定念完了，咱们拿 gcc 验。写两个加法的函数，一个的参数有四个，另一个的参数有五个，咱们用 -O2 编：

```c
int sum4(int a, int b, int c, int d)
{
    return a + b + c + d;
}

int sum5(int a, int b, int c, int d, int e)
{
    return a + b + c + d + e;
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c sumargs.c -o sumargs.o
$ arm-none-eabi-objdump -d sumargs.o

sumargs.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <sum4>:
   0:	4408      	add	r0, r1
   2:	4410      	add	r0, r2
   4:	4418      	add	r0, r3
   6:	4770      	bx	lr

00000008 <sum5>:
   8:	4408      	add	r0, r1
   a:	4410      	add	r0, r2
   c:	4418      	add	r0, r3
   e:	9b00      	ldr	r3, [sp, #0]
  10:	4418      	add	r0, r3
  12:	4770      	bx	lr
```

sum4 的四行就是座次表本身：r0 到 r3 各坐一个参数，加完的答案留在 r0，回家的路交给末尾的 bx lr 走。sum5 的第五个参数没有座位了，它走的是栈：头三条加法进门就做完了，接着才轮到 `ldr r3, [sp, #0]` 把 e 从栈顶捞了回来。那第五个参数是谁放上去的？咱们把调用方也编出来看：

```c
extern int sum5(int a, int b, int c, int d, int e);

int call5(void)
{
    return sum5(1, 2, 3, 4, 5);
}
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c caller.c -o caller.o
$ arm-none-eabi-objdump -d caller.o

caller.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <call5>:
   0:	f04f 0c05 	mov.w	ip, #5
   4:	b500      	push	{lr}
   6:	b083      	sub	sp, #12
   8:	2304      	movs	r3, #4
   a:	2203      	movs	r2, #3
   c:	2102      	movs	r1, #2
   e:	f8cd c000 	str.w	ip, [sp]
  12:	2001      	movs	r0, #1
  14:	f7ff fffe 	bl	0 <sum5>
  18:	b003      	add	sp, #12
  1a:	bd00      	pop	{pc}
```

call5 的准备动作咱们读下来就是分工表的实操：`mov.w ip, #5` 把第五个参数装进了草稿寄存器，`sub sp, #12` 开出的 12 个字节里，放参数的占 4 个，多出来的 8 个不是约定逼的。AAPCS 只要求函数入口的栈对齐到 8 字节，push {lr} 之后减 4 个字节就回到了对齐，多减的部分是 gcc 的分配习惯，它把栈上传参的地方按 8 的倍数取整、再补上保对齐的零头。咱们把 5 到 8 个参数的调用方各编了一个，栈上的参数实际占 4、8、12、16 字节，sub sp 开出的依次是 12、12、16、20，取整加保对齐的零头都在里头。`str.w ip, [sp]` 把参数放了进去，然后才轮到 r0 到 r3 坐进各自的座位，bl 也就跟着出发了。调用完的 `add sp, #12` 是调用方自己在收栈。参数的上栈、栈的回收，全由调用方包了，谁开的场谁收场。

两张欠条在这里付清了。C 语言的硬件侧面那一章里 led_on 的头一个参数 gpio 走 r0，咱们现在知道那是座次表的第一个座位。编程模型那一篇的 work 拿 r0 当输入又当输出，咱们现在能说全它为什么行：r0 是参数座次的头一位，也是返回值的座位，一个寄存器身兼了两职，短函数的进和出都走它。

动手的活咱们挑 strlen。它短、真用得上、还是 C 标准库的原件，汇编版的每个动作咱们都看得见。启动和函数咱们写在 strlen.s，调用方写在 C 的那一边：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000          /* initial SP, top of 20K SRAM */
    .word Reset_Handler       /* reset vector */

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    bl   main                 /* the C world takes over */
park:
    b    park                 /* if main ever comes back, wait here */

    .thumb_func
    .global my_strlen
    /* unsigned int my_strlen(const char *s) */
my_strlen:
    push {r4, lr}             /* r4 is callee-saved: borrow it, then return it */
    movs r4, #0               /* r4 = index */
scan:
    ldrb r3, [r0, r4]         /* r3 = s[index], byte zero-extended */
    cmp  r3, #0               /* hit the terminator? */
    beq  done
    adds r4, r4, #1           /* index++ */
    b    scan
done:
    mov  r0, r4               /* the answer travels back in r0 */
    pop  {r4, pc}             /* restore r4, jump home */
```

```c
unsigned int my_strlen(const char *s);

int main(void)
{
    volatile unsigned int n;

    n = my_strlen("M3");
    for (;;)
        ;
}
```

几个写法的讲究咱们交代在前面。my_strlen 是用 `.thumb_func` 标过的，链接器才会给它带末位 1 的地址，这是编程模型那一篇讲过的机关。函数里咱们拿 r4 当下标，抢在动 r4 的前头，`push {r4, lr}` 把它和回家的路一起存好。收工的时候 `mov r0, r4` 把答案放进返回值的座位，`pop {r4, pc}` 一次还清了两样东西，pc 是跳转的目标，所以 pop 会读它末位的标签，流水线那一篇的名单里有它。编译链接的活三步走完，三步的分工是 gcc 编 C、as 编汇编、ld 做链接：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O0 -c strlen_main.c -o strlen_main.o
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o strlen.o strlen.s
$ arm-none-eabi-ld -T f103.ld -o strlen.elf strlen_main.o strlen.o
$ arm-none-eabi-objdump -d strlen.elf

strlen.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <main>:
 8000008:	b580      	push	{r7, lr}
 800000a:	b082      	sub	sp, #8
 800000c:	af00      	add	r7, sp, #0
 800000e:	4803      	ldr	r0, [pc, #12]	@ (800001c <main+0x14>)
 8000010:	f000 f809 	bl	8000026 <my_strlen>
 8000014:	4603      	mov	r3, r0
 8000016:	607b      	str	r3, [r7, #4]
 8000018:	e7fe      	b.n	8000018 <main+0x10>
 800001a:	bf00      	nop
 800001c:	08000038 	.word	0x08000038

08000020 <Reset_Handler>:
 8000020:	f7ff fff2 	bl	8000008 <main>

08000024 <park>:
 8000024:	e7fe      	b.n	8000024 <park>

08000026 <my_strlen>:
 8000026:	b510      	push	{r4, lr}
 8000028:	2400      	movs	r4, #0

0800002a <scan>:
 800002a:	5d03      	ldrb	r3, [r0, r4]
 800002c:	2b00      	cmp	r3, #0
 800002e:	d001      	beq.n	8000034 <done>
 8000030:	3401      	adds	r4, #1
 8000032:	e7fa      	b.n	800002a <scan>

08000034 <done>:
 8000034:	4620      	mov	r0, r4
 8000036:	bd10      	pop	{r4, pc}
 8000038:	Address 0x8000038 is out of bounds.
```

C 那一侧的 main 一共九条指令，咱们逐条认。`push {r7, lr}` 是 gcc 自己的序幕，r7 是它挑的帧指针，也在 r4 到 r11 的保存区里。随后的 `sub sp, #8` 给局部变量 n 开出栈位，n 只占了 4 字节，多出来的一半也是在保 8 字节对齐的整。`add r7, sp, #0` 把帧指针安在了栈顶。`ldr r0, [pc, #12]` 从字面量池把串的地址装进了 r0，字面量 0x08000038 指的地方就是 “M3” 三个字节（4d 33 00）的住处，参数这就上了座。bl 出发了，回来以后 `mov r3, r0` 接住了返回值，`str r3, [r7, #4]` 把它存进了局部变量 n，然后停进了死循环。停在 800001a 的 nop 是汇编器给字面量池垫的对齐字，流水线那一篇 pcrd.elf 的尾巴上咱们见过同款。反汇编的末行还印了一句 Address 0x8000038 is out of bounds，这句界外同样是真跑出来的。串的三个字节住进了 .text 的尾巴，把段长凑成了 0x33 个字节，0x8000038 后头就剩了 3 个，objdump 想按词读而读不满，就报了这句界外。咱们把尾巴补齐 4 个字节再编一遍，它印出来的就是一行 .word 0x0000334d，小端读回去的还是串的三个字节加补上的一个零。

咱们再拍一张单步表，看的列是步数、pc、r0、r3、r4、sp、lr：

```console
$ for n in $(seq 0 26)
  do
    /home/charliechen/micro-forge/build/micro-forge run strlen.elf \
        --max-steps $n --snapshot-json s$n.json 2>/dev/null
    jq -r --argjson n $n '[$n, .cpu.pc, .cpu.regs.r0, .cpu.regs.r3, .cpu.regs.r4,
        .cpu.sp, .cpu.lr] | @tsv' s$n.json
  done
0	0x08000020	0x00000000	0x00000000	0x00000000	0x20005000	0xffffffff
1	0x08000008	0x00000000	0x00000000	0x00000000	0x20005000	0x08000024
2	0x0800000a	0x00000000	0x00000000	0x00000000	0x20004ff8	0x08000024
3	0x0800000c	0x00000000	0x00000000	0x00000000	0x20004ff0	0x08000024
4	0x0800000e	0x00000000	0x00000000	0x00000000	0x20004ff0	0x08000024
5	0x08000010	0x08000038	0x00000000	0x00000000	0x20004ff0	0x08000024
6	0x08000026	0x08000038	0x00000000	0x00000000	0x20004ff0	0x08000014
7	0x08000028	0x08000038	0x00000000	0x00000000	0x20004fe8	0x08000014
8	0x0800002a	0x08000038	0x00000000	0x00000000	0x20004fe8	0x08000014
9	0x0800002c	0x08000038	0x0000004d	0x00000000	0x20004fe8	0x08000014
10	0x0800002e	0x08000038	0x0000004d	0x00000000	0x20004fe8	0x08000014
11	0x08000030	0x08000038	0x0000004d	0x00000000	0x20004fe8	0x08000014
12	0x08000032	0x08000038	0x0000004d	0x00000001	0x20004fe8	0x08000014
13	0x0800002a	0x08000038	0x0000004d	0x00000001	0x20004fe8	0x08000014
14	0x0800002c	0x08000038	0x00000033	0x00000001	0x20004fe8	0x08000014
15	0x0800002e	0x08000038	0x00000033	0x00000001	0x20004fe8	0x08000014
16	0x08000030	0x08000038	0x00000033	0x00000001	0x20004fe8	0x08000014
17	0x08000032	0x08000038	0x00000033	0x00000002	0x20004fe8	0x08000014
18	0x0800002a	0x08000038	0x00000033	0x00000002	0x20004fe8	0x08000014
19	0x0800002c	0x08000038	0x00000000	0x00000002	0x20004fe8	0x08000014
20	0x0800002e	0x08000038	0x00000000	0x00000002	0x20004fe8	0x08000014
21	0x08000034	0x08000038	0x00000000	0x00000002	0x20004fe8	0x08000014
22	0x08000036	0x00000002	0x00000000	0x00000002	0x20004fe8	0x08000014
23	0x08000014	0x00000002	0x00000000	0x00000000	0x20004ff0	0x08000014
24	0x08000016	0x00000002	0x00000002	0x00000000	0x20004ff0	0x08000014
25	0x08000018	0x00000002	0x00000002	0x00000000	0x20004ff0	0x08000014
26	0x08000018	0x00000002	0x00000002	0x00000000	0x20004ff0	0x08000014
```

咱们顺着表把分工的表演看一遍。第 5 步的 ldr 把串地址装进了 r0，参数这就位了。第 6 步的 bl 出了发，lr 装上的是 0x08000014，正是 main 里 bl 的下一条。第 7 步的 push 把 sp 从 0x20004ff0 压到了 0x20004fe8，抢在动 r4 的前头存好，约定就落在了这一步的现场。第 9 到 19 步循环了三轮，r3 依次装上了 0x4d、0x33、0，读到的正是 M、3 和结尾的零，r4 从 0 数到了 2。第 22 步的 `mov r0, r4`，让答案 2 坐进了返回值的座位。第 23 步的 pop 一次还两样，r4 还原成了 0，sp 回到了 0x20004ff0，pc 回到了 0x08000014。第 24 步 main 的 `mov r3, r0` 把返回值接住。进与出的座次、借与还的往来，每一步都对得上分工表的安排。

表里有一处咱们认过的仪器脾气要标出来：两处 bl 写下的 lr 都是偶数（0x08000024、0x08000014），真芯片上 bl 写的是下一条地址再或上 1，末位的 1 是 Thumb 的标签。模拟器的 32 位 bl 漏写了末位，pop 往 pc 里装数的时候也不查标签，两头都松了手，程序照样跑完了，这是流水线那一篇仪器册子里记过的行，咱们看表时心里有数就行。

约定也不是咱们玩具程序的家规。真固件里的 HAL_InitTick 进门没几步就是 `push {r4, lr}`（住在 0x08000228），黄金模板的 main 进门头一条是 `stmdb sp!, {fp, lr}`（住在 0x0800010c），fp 就是 r11 的别名。gcc 挑帧指针的口味随版本和优化在变，r7 和 r11 都干过这一行的活，两位都在 r4 到 r11 的保存区里，当帧指针的待遇就是被保存。咱们翻过的每个 C 函数都在守约，今天咱们才认出大家签的是同一份合同。

手里有了分工表，编程模型那一篇的另一件事咱们也能看懂了：进异常时硬件自动压栈的八个字，名单是 xPSR、PC、LR、R12、R3 到 R0 这样的座次。咱们对照分工表一读就明白，r0 到 r3 是参数、r12 是草稿、lr 是回家的路，八个字恰好是一次调用现场的全部残余，硬件替中断处理函数把现场接住了。完整的戏码异常与中断那一章开演。

## 地址对齐：四字节是本分，M3 对单条访存网开一面

字访问要落在四的倍数地址上，半字访问要落在二的倍数地址上，这就是咱们说的对齐。它为什么是纪律、谁在守纪律、违反了会怎样，咱们一层层看下来。

头一层的守卫是编译器和链接器。C 的自然对齐咱们在 C 语言那一章验过，GPIO_TypeDef 的七个成员一格四字节严丝合缝。段的起始地址由链接器守着，咱们拿黄金模板的 ELF 看段头：

```console
$ arm-none-eabi-objdump -h /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf | head -12
/home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf:     file format elf32-littlearm

Sections:
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000ab8  0800010c  0800010c  0000110c  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  2 .data         0000000c  20000000  08000bc4  00002000  2**2
                  CONTENTS, ALLOC, LOAD, DATA
  3 .bss          00000004  2000000c  08000bd0  0000200c  2**2
```

Algn 一列的 2\*\*2 说的就是四字节对齐，.text、.data、.bss 都是齐的。咱们写的 C 想错对齐都难，变量都坐在各自的位子上，段头也排齐了。

那要是咱们亲手违反一次呢？咱们写一段程序，把两个花样词存进对齐的地址，然后故意给基址加了个一，拿错对齐的地址去做一次 ldr、一次 ldm。源码咱们存在 align.s：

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
    ldr  r0, =0x20000100
    ldr  r1, =0xAABBCCDD
    str  r1, [r0]              /* [0x20000100] = 0xAABBCCDD */
    ldr  r1, =0x11223344
    str  r1, [r0, #4]          /* [0x20000104] = 0x11223344 */
    adds r0, #1                /* r0 = 0x20000101: deliberately misaligned */
    ldr  r2, [r0]              /* misaligned single word load */
    ldm  r0, {r5, r6}          /* misaligned multi-register load */
    movs r4, #0x5a             /* mark: reached here without a fault */
park:
    b    park
```

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o align.o align.s
$ arm-none-eabi-ld -T f103.ld -o align.elf align.o
$ /home/charliechen/micro-forge/build/micro-forge run align.elf \
    --max-steps 20 --snapshot-json align_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → align_snap.json
$ jq '.cpu | {mode, pc, r0: .regs.r0, r2: .regs.r2, r5: .regs.r5, r6: .regs.r6,
       r4: .regs.r4}' align_snap.json
{
  "mode": "thread",
  "pc": "0x0800001c",
  "r0": "0x20000101",
  "r2": "0x44aabbcc",
  "r5": "0x44aabbcc",
  "r6": "0x00112233",
  "r4": "0x0000005a"
}
```

结果咱们分两半读。头一半是单条的 ldr，r2 读回来的 0x44aabbcc 值得咱们对一遍数：内存里 0x20000100 住的是 0xAABBCCDD、0x20000104 住的是 0x11223344，都是小端摆放的，咱们从 0x20000101 起读四个字节，CC BB AA 44 拼出来的正是 0x44aabbcc。模拟器把它原样算对了，单条的 ldr 在真芯片上也是合法的。权威指南的存储器系统一章写得明白：M3 支持单条访存的非对齐，代价是总线接口把它拆成了多次对齐传输，多花几拍的工夫。开头问的为什么是纪律，答案也在这一句里：内存和总线之间的路按对齐的词铺，一趟搬的是一个对齐的词，访问落在格子上就一趟走完了，出了格子的访问就得拆成几趟，纪律省的就是这些趟数。咱们把口径说宽一点，非对齐支持的名单是 ldr、str、ldrh、strh 这几家单条访存，独占访问（ldrex、strex）是必须对齐的，位带别名区也别错对齐（位带是内存映射那一章的正题，咱们在这里只记一句）。

轮到 ldm 就换了一副脸色。真芯片上它没有商量的余地：多寄存器家族（ldm、stm、push、pop）要求字对齐，违反的直接 UsageFault。模拟器这里照样跑了过去，r5、r6 各拿到了一个数，r4 的 0x5a 证明执行一路走到了底。仪器册子咱们添一行：模拟器对错对齐的多寄存器访存不罚，这一类的 bug 咱们不能拿它验，真板接上以后拿 UsageFault 的现场对质。

还有一个开关咱们记下：CCR（配置与控制寄存器，Configuration and Control Register）里的 UNALIGN_TRP 位（地址 0xE000ED14），写 1 之后任何非对齐的访问都会变成 UsageFault。开发期咱们把它打开，藏着的错对齐就一个个现了形。

错对齐最常见的两条来路咱们也交代一下：把字节缓冲强转成 uint32_t 指针去读，手工拼地址时 +1 手滑。头一种因为 M3 网开了一面，平时能跑、只是慢了点，UNALIGN_TRP 一开它就现了形。外设区的访问要另说，那边连单条的非对齐都不保证。咱们写 C 的时候守好定宽类型和自然对齐，汇编里咱们别手工加偏移，纪律就守住了。

## 读启动文件：这一小把名字，够咱们把 Reset_Handler 读下来

手艺验收的时刻到了。黄金模板的启动文件是 ST 写的真代码，它的名字是 startup_stm32f103xb.s，住在 third_party/STM32CubeF1 的 CMSIS 模板目录里，CMakeLists 引的就是它。咱们把 Reset_Handler 的正文原样搬过来，咱们头一遍裸读，圈出读不懂的地方，对照的活交给速查表：

```asm
Reset_Handler:

/* Call the clock system initialization function.*/
    bl  SystemInit

/* Copy the data segment initializers from flash to SRAM */
  ldr r0, =_sdata
  ldr r1, =_edata
  ldr r2, =_sidata
  movs r3, #0
  b LoopCopyDataInit

CopyDataInit:
  ldr r4, [r2, r3]
  str r4, [r0, r3]
  adds r3, r3, #4

LoopCopyDataInit:
  adds r4, r0, r3
  cmp r4, r1
  bcc CopyDataInit

/* Zero fill the bss segment. */
  ldr r2, =_sbss
  ldr r4, =_ebss
  movs r3, #0
  b LoopFillZerobss

FillZerobss:
  str  r3, [r2]
  adds r2, r2, #4

LoopFillZerobss:
  cmp r2, r4
  bcc FillZerobss

/* Call static constructors */
    bl __libc_init_array
/* Call the application's entry point.*/
  bl main
  bx lr
```

咱们对表复盘。`ldr r0, =_sdata` 的三连是字面量池，地址由链接脚本算好了交进来，_sdata 这些名字的戏在启动那一章。CopyDataInit 的头两行是寄存器偏移访存，`ldr r4, [r2, r3]` 从源基址加下标的地方取词，`str r4, [r0, r3]` 写到目的基址加下标的地方，跟咱们 addr.s 里的 `ldr r5, [r1, r3]` 一个模子。`adds r3, r3, #4` 干的是下标走步的活，一步跨过的是四字节，正好一个词的宽度。LoopCopyDataInit 的三行是循环的骨架，算出下一个要写的地址、cmp 比一比到头没有、bcc 没到就回头，bcc 的意思是 carry clear 跳转，也就是无符号的小于。

FillZerobss 的两行值得咱们多看一眼：`str r3, [r2]` 加 `adds r2, r2, #4`，存的是一个词，基址走的是四步。咱们这一章刚认过它的合体形态，就是后索引写回的 `str r3, [r2], #4`，一条就顶了两条。ST 的启动文件用的是朴素的两条写法，效果是一样的，咱们读起来反而更直白，同一件事的两种写法摆在真代码里，咱们都认得。

开头的 `bl SystemInit` 咱们单独交代一句。它在 ST 的模板里是留给系统初始化的钩子，黄金模板里的 SystemInit 却是个只剩一条 bx lr 的空壳，真配时钟的活是 main 里的 SystemClock_Config 干的，编程模型那一篇五十万步快照里 clock 报的 64 MHz，就是 SystemClock_Config 跑过的证据。空壳的来由排在启动那一章，时钟的正戏在时钟树那一章，咱们在这里把指令读对就行。收尾的三行各有各的去处。bl __libc_init_array 把 C 全局构造的活干了，bl main 进咱们的世界，末尾的 bx lr 预备的是 main 不该回来的场合：LR 里装的还是复位值 0xffffffff，编程模型那一篇咱们说过，那是一个没有家的路标。

咱们接着看 Reset_Handler 的正文：它自己把 r0 到 r4 当草稿一路使了下来，保存的事一个没做。它的特权来自一个事实：调用约定保护的是调用方，而它的调用方压根不存在。它调用的 SystemInit、__libc_init_array、main 照样在约定之内办事，出格的只有它自己。

拷贝 .data 与清 .bss 的完整故事、弱符号怎么让 Default_Handler 顶班、向量表怎么摆进 Flash 的最前面，剩下的这些内容都留到启动那一章正面讲，咱们这里验收的只有一件事：名单够不够用。咱们裸读下来能懂个八九不离十，验收就算过了。

立场咱们也在这里挑明。咱们不拿汇编写程序，写小段的场合却是真实存在的：启动代码、RTOS 的上下文切换、掐着周期算的时序测量，这些地方 C 递不出咱们要的保证。等咱们到 RTOS 那一章，会亲眼看到 PendSV 的切换代码只能用汇编写。读是咱们的常态，写是偶尔的特例，特例真的出现时，咱们已经有了手艺。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题：

- 962 条真固件指令里有多少个不同的名字？四类各占多少条、哪两类占了大头？
- `ldr r4, [r1, #8]!` 与 `ldr r5, [r1], #4` 这两条，取数的地址差在哪、写回差在哪？
- a[i] 的读取落到指令上是哪一条？乘四的放大花了几条指令的钱？
- 前四个参数走哪、第五个走哪？r0 和 r4 的保存责任分别在谁手上？
- 错对齐的单条 ldr 和多寄存器 ldm，真芯片上各是什么下场？平时是谁在替咱们守对齐？
- 启动文件里 `ldr r4, [r2, r3]` 和 `str r3, [r2]` 各干的是什么活？后一条的两条写法合起来等价于咱们认过的哪种寻址？

然后咱们动三次手。头一件：把 strlen_main.c 里的串换成五个字符的 Thumb，咱们在纸上预言 r4 的终值和总步数，咱们再重跑单步表对答案。第二件：给 addr.s 的后索引指令把 #4 换成 #8，预言一下 r1 的终值再跑。第三件：把 my_strlen 里的 push 和 pop 删掉，返回改成了 bx lr，r4 咱们照用，咱们重跑一遍。程序多半照常收了工，因为 main 的代码恰好不指望 r4，可快照里的 r4 会停在 2，被调方把自己的下标漏在了别人的寄存器里。约定被违反了之后多半不当场发作，它会等下一个真用 r4 的调用方出现才炸，咱们把“没炸”的场面亲眼看见，比咱们背十遍规则记得牢。哪一问答不上来的话，咱们就翻回对应的小节再读一遍，问题跟小节是一一对应的。

::: tip 三层验证
- 🖥 电脑：普查管线、idx.c 与 sumargs.c、caller.c 的编译反汇编、push 与 stmdb 的编码对照，咱们全在开发电脑上真跑，贴的是真输出。
- 🔬 模拟器：本章主验证层。addr.elf 的寻址单步表、bshift.elf 的移位对照、strlen.elf 从 C 进汇编的二十七步、错对齐的两条访问，咱们全在 micro-forge 里真跑，快照即证据。
- 🔌 真板：错对齐 ldm 的 UsageFault、UNALIGN_TRP 拦人的效果、bl 写进 LR 的末位 1，等咱们把板子接上亲手看。
:::

---

处理器本体的第三篇到这就收了工，整站也跟着走完了。三篇合起来是一套完整的认识：编程模型那一篇清点了家当，流水线那一篇看了家当怎么转，这一篇听清了它的话音。962 条指令里认熟的一小把名字、方括号里的寻址花样、捎在指令里的移位、函数之间的分工合同，这些就是咱们从处理器本体带走的东西。

咱们的下一站是内存系统。课程总览那一篇的课程地图上，排在处理器本体后头的就是它：4GB 的地址空间怎么划、位带是怎么回事、一条 store 到 GPIO 的完整旅程怎么走，咱们手里的 ldr 和 str 到了那里要换一张大地图看。启动文件的逐行细读、异常压栈的八个字，也都各自有主场在等着咱们。咱们下一站见。
