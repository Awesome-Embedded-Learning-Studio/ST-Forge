---
title: 指令地图：真固件里数出指令的名字
description: 拿黄金模板的真固件数一遍 962 条指令，数出 44 个名字，再按数据处理、访存、分支、杂项四类收一张速查名单。
chapter: 2
order: 1
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 指令地图：真固件里数出指令的名字

咱们在导览页领到了这一章的验收标准，它要咱们读得懂反汇编、写得出小函数。头一门手艺咱们就从这一页开练。翻开 Armv7-M 架构手册的指令章节，迎接咱们的是几百个条目，密密麻麻的名单很容易把人吓退。这一页回答的就是那个入门问题：这么多指令，咱们该从哪一批认起？笔者的答案是拿真代码数一遍，手册咱们留给查阅。黄金模板的固件构建出来就是咱们的样本，上一章咱们拿它核过指令宽度，962 条是一条条数过来的。这一章咱们换个问法：这 962 条里，究竟出现了多少个不同的指令名字？

## 数真固件：962 条里数出多少个名字

数数的活咱们交给一条命令管线。objdump 是随 ARM 工具链来的反汇编工具，咱们拿它把固件逐条指令印出来，输出里地址、编码、助记符各占一列，中间隔的是制表符，咱们用 awk 抠出助记符那一列，把 .w、.n 的宽度后缀并掉（w 标 32 位的宽形式，n 标 16 位的窄形式），再照出现的次数排序。命令开头指向的 STM32F1.elf 是笔者在自己电脑上构建黄金模板后得到的产物，仓库里没有预构建好的固件，您要照着跑，就得自己构建一遍黄金模板的工程，再把路径换成您机器上的构建产物。管线咱们在开发电脑上真跑了一遍，贴出来的就是真输出：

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

榜单的口径咱们得交代清楚，因为并掉不同后缀会得到不同的总数。objdump 印出来的原始名字一共 77 个，beq 和 beq.w、b 和 b.n 这类宽窄写法各算各的。命令里的 sed 把宽度后缀并掉，名字就降到了 62 个。咱们顺着名单还能看出几路分家：beq 和 b 差一个条件后缀，movs 和 mov 差一个设标志的后缀，ldrb 与 ldr 差的是访问宽度，it 名下也还挂着 ite 这样的排班写法。咱们把条件后缀也并回本体（beq 并进 b、orrne 并进 orr）数到底，962 条指令里剩下的只有 44 个名字。

并完重排的前十名咱们也数了出来。头前四名是咱们眼熟的 ldr 219、b 157、str 68、cmp 68，咱们接着念 mov 58、bl 48、movs 37、lsls 37，收尾的两个名额归了 bic 28 和 add 27。十个名字盖住了 747 条，占了将近八成。这里有一处口径的岔路咱们要给您标出来：747 与上面 head -12 的名次对不上，因为 head -12 是宽度并掉、条件未并的名单，它的前十合计只有 639。并到底的这几个数是笔者当时真跑的结果，b 一家的 157 能当场拆给您看：可见的 50 加 beq 35，再算上它身后没进前十的条件亲戚。mov 并完报的 58，笔者没能拆出它的并法，它对不上宽度并完的 53，也不是 53 加 movs 的 37。您自己跑一遍不带 head 的管线就能对着核，数字对不上的时候，咱们就对并类的口径。

读反汇编的底气就是从这数出来的。手册条目咱们留给查阅，咱们认熟的是那一小把高频的名字，反汇编到了咱们手里就能顺着读下去。

## 四类地图：按指令干的活分家

44 个名字咱们要是照字母序排，咱们记不住几个，所以咱们按指令干的活给它们分了四类，地图就出来了。数据处理这一类是在寄存器里算的，咱们把搬数、加减、比较、位运算、移位都算在里面。访存这一类咱们拿它跟内存打交道，load/store 架构的纪律编程模型那一章咱们认过，算的活只在寄存器之间做，内存里的数要经访存指令搬进来、算完再送回去，它们干的就是搬运。分支是换 PC 的路，咱们跳转用的 b 一家、bl、bx 都住在这一类里。剩下的咱们归成杂项，nop 帮咱们占位，it 给咱们的条件执行排班，mrs 和 msr 替咱们读写特殊寄存器。咱们顺带还能看到 it 和 nop 在编码表里挨得很近，0xBF 打头的编码段就是它们俩的<RefLink id="1" preview="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e, A5.7 If-Then, and hints" />。

```mermaid
flowchart TB
    FIRMWARE["黄金模板固件的 962 条指令"] --> A["数据处理 388 条<br/>寄存器里算"]
    FIRMWARE --> B["访存 326 条<br/>内存与寄存器之间搬"]
    FIRMWARE --> C["分支 230 条<br/>换 PC 的路"]
    FIRMWARE --> D["杂项 18 条<br/>占位、排班、读写特殊寄存器"]
```

四类各自的分量，咱们拿同一份脚本数了出来：

| 类 | 干的活 | 条数 | 占比 |
| --- | --- | --- | --- |
| 数据处理 | 搬数、算术、比较、位运算、移位 | 388 | 40% |
| 访存 | 内存与寄存器之间搬 | 326 | 34% |
| 分支 | 换 PC 的路 | 230 | 24% |
| 杂项 | 占位、排班、读写特殊寄存器 | 18 | 2% |

访存加数据处理占了七成多，这颗内核的日子就是搬数和算数。接着咱们把速查名单收拢出来，新面孔咱们配上本章的真代码，老朋友的出身咱们也标上。名单咱们按助记符的本体来数，movs 这类设标志的变体、.w 这类宽度变体、beq 这类条件变体都并进本体，收下来是 25 行的表、27 个名字。半字的 ldrh、双字的 ldrd 这类变体名单外还有，咱们见到了认得就行。M4 才有的 DSP 指令咱们这颗内核压根没有，Cortex-M3 的技术参考手册（TRM）在介绍它实现的 Armv7-M 架构时写得明白，E 变体的 DSP 指令不在里面<RefLink id="2" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, 1.1 引言，ARMv7-M 子集的说明" />。

## 速查名单：四张表，27 个名字

咱们把数据处理的名次摆头一张，算的活全在寄存器里。mov 咱们在编程模型那一章的 tour.s 里第一次见，add、sub、cmp 的例子都排在本章：

| 指令 | 干什么 | 咱们在哪见过 |
| --- | --- | --- |
| mov（movs、mov.w） | 搬数、装立即数 | 编程模型那一章的 tour.s |
| add（adds、add.w） | 加法 | 本章的 addr.s |
| sub（subs、sub.w） | 减法 | 本章后文 strlen 例子里 main 的序幕 |
| cmp | 相减只设标志，结果丢掉 | 本章的 my_strlen |
| and（ands） | 按位与 | 黄金模板的 main |
| orr（orrs） | 按位或 | 黄金模板的 main |
| bic（bics） | 位清除，掩码取反再与 | 黄金模板的 HAL 代码 |
| tst | 按位与只留标志，位测试版 | 黄金模板的 HAL 代码 |
| lsl（lsls，lsr 同理） | 左移 | 本章的 bshift.s |

第二张是访存的名次，咱们数到 ldr 时它排到了全固件第一（出场 219 条），这一桌后面咱们用一整节的单步表伺候您：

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
| bx | 读着 LR 的标签回家 | 编程模型那一章的 work |
| blx | 带链接的寄存器跳转 | 编程模型那一章的 tour.s |
| cbz、cbnz | 为零或非零则跳 | cbz 在 C 语言那一章，cbnz 在黄金模板那一章 |

杂项的名次最薄，962 条里它只占了 18 条，mrs 和 msr 咱们在编程模型那一章切换 PSP 的 psp.s 里刚用过：

| 指令 | 干什么 | 咱们在哪见过 |
| --- | --- | --- |
| nop | 占位，什么也不干 | 流水线那一章的 pcrd.s |
| it（ite 排班族） | 条件执行的排班表 | 编程模型那一章专讲过 |
| mrs、msr | 读写 xPSR、CONTROL 这些特殊寄存器 | 编程模型那一章的 psp.s |

出处列的口径咱们再交代一层。写正文篇章的（cbz、cbnz、tour.s、psp.s 这些），您回翻那一章的贴文就能见到。写黄金模板的几格（and、orr、bic、tst、strb）正文的贴文里没有，它们住在黄金模板固件的反汇编里，咱们拿 `objdump -d` 翻固件的 STM32F1.elf，grep 指令名就能翻到它们的住处。本章后面几页引到的 mov.w ip 和 HAL_InitTick 的 push 也是同一条翻法。它们咱们后面还会再见到，mov.w ip 下一页就在寻址方式那一页等着咱们，HAL_InitTick 的 push 则到调用约定那一页再碰。

## 名单拿着能干什么

名单上写得最密的，要数访存那一桌的方括号：`ldr r5, [r1, r3]` 这对括号怎么读，地址是谁当场算出来的，咱们在下一页把寻址方式的全部给法一条条列给您，就是[寻址方式：地址由访存指令当场算出来](./02-addressing-modes)。数据处理那一桌的指令普遍能捎一道移位而不另花一条指令，桶形移位器那一页咱们把它正面讲一遍。

名单也是后面几页的底子。咱们把函数调用的分工表留到调用约定那一页给全，到那页咱们交代参数走哪些寄存器、该谁保存。最后一页咱们拿着速查名单去裸读 ST 写的启动文件。这几页咱们走完，导览页立的头一门手艺（读得懂反汇编）就算到手了。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2010"
    chapter="A5.7 If-Then, and hints"
    quotes="The encoding of if-then instructions, and hints, is: bits[15:8] = 10111111 || Table A5-7 If-Then and hint instructions: IT, NOP, YIELD, WFE, WFI, SEV share this encoding space"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="第 1 章引言，处理器实现的 ARMv7-M 子集"
    quotes="ARMv7-M. A Thumb-2 Instruction Set Architecture (ISA) subset, consisting of all base Thumb-2 instructions, 16-bit and 32-bit, and excluding blocks for media, Single Instruction Multiple Data (SIMD), enhanced Digital Signal Processor (DSP) instructions (E variants), and ARM system access."
  />
</ReferenceCard>
