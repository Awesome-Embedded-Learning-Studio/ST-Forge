---
title: SRAM：字节能进能出，一步不用等
description: SRAM 的双稳态单元为什么不欠等待拍，按字节、半字、全字访问意味着什么，以及错对齐在单条访存、多寄存器访存和外设区那里各自的下场。
chapter: 3
order: 4
tags:
  - blue-pill
  - memory
difficulty: intermediate
---

# SRAM：字节能进能出，一步不用等

[上一页](./03-prefetch-buffer)收尾的时候咱们留过一个问：往 SRAM 写一个字节，要不要等？这一页就答它。答案用不着查什么隐藏配置，RM0008（STM32F103 的参考手册）写 SRAM 的一节，从头到尾就没有出现过等待的字眼。咱们要看的就是这段沉默的来路：SRAM 的存储单元跟 Flash 铺的不是一种材质，读出的速度跟得上内核，字节的进出也很自在。

## 材质换了：通电就记着的双稳态

SRAM 的一个存储单元，是六颗晶体管搭出来的双稳态电路。双稳态的意思是它有两个都站得住的状态，通着电它就停在其中的一个上，读出来的是 0 还是 1，看它停在了哪边。咱们把电断了，状态就散了，再上电它记的是什么，咱们谁也不担保。这跟 Flash 靠浮栅上的电荷存数是两条路子：浮栅的数断电也留住，可是把电荷分辨出来的放大电路要花时间，这个时间是刻在工艺里的，主频升了它也不跟着升。双稳态电路的读出没有这道工序，访问的速度跟得上内核，这就是它跟 Flash 最大的不同。

接口给得也够敞亮的。RM0008 的嵌入式 SRAM 一节咱们逐句对过，SRAM 可以按字节、半字（16 位）、全字（32 位）地访问，起始地址是 0x20000000<RefLink id="1" preview="RM0008 Rev 21, 3.3.1 Embedded SRAM" />。C8T6 实装的容量是 20 KB，数据手册给的内核性能标称是 1.25 DMIPS/MHz，后面括号里写的条件正是零等待的存储器访问<RefLink id="2" preview="STM32F103x8/B 数据手册, General description" />。咱们把两个出处摆在一起，话就说全了：上一页里那个零等待的世界，在 SRAM 这边是真的，Flash 那边靠等待数加预取凑出来的东西，这里天生就都齐了。

两条路的差别，咱们画在一张图里。Flash 那边走的是等两拍加垫子，SRAM 这边是直通的：

```mermaid
flowchart LR
    subgraph Flash["Flash（读出约 41.7 ns，要插等待）"]
        F[FLITF 接口] -->|"等 2 拍，垫子垫回顺序流"| C
    end
    subgraph SRAM["SRAM（读出跟得上内核）"]
        S[SRAM 20 KB] -->|"零等待，字节、半字、全字都行"| C[内核总线]
    end
```

咱们把图放平了看：Flash 的读出要过 FLITF（Flash 接口）这道关，等拍和预取发生的地点都在这道里，SRAM 的访问从地址到数据，中间没有这样的关口。咱们写程序的时候不用做任何配置，直通的路就是开着的。

## 字节能进能出：上模拟器跑一遍

RM0008 写下的“按字节访问”，咱们光读手册是不放心的，得亲眼看一回字节落下去的时候邻居动没动。这个实验咱们就放在模拟器（micro-forge）上跑，写了个 sramb.s：往 SRAM 的一块草稿地写一个花样词，再用字节的写法只动它的最低字节，末了按字节、按词各读一遍：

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
    ldr  r0, =0x20000100    /* r0 = scratch base in SRAM */
    ldr  r1, =0xAABBCCDD    /* a pattern word */
    str  r1, [r0]           /* [0x20000100] = 0xAABBCCDD, little endian */
    movs r2, #0x11
    strb r2, [r0]           /* byte store: touch only the lowest byte */
    ldr  r3, [r0]           /* r3 = ? */
    ldrb r4, [r0, #1]       /* r4 = ? */
    adds r0, #1
    ldrb r5, [r0]           /* r5 = ? */
park:
    b    park
```

编译链接的活咱们自己用两条命令来干，链接脚本用的是八行的 f103.ld，它把向量表和代码放进 0x08000000 起的 Flash，把数据放进 0x20000000 起的 SRAM，后面讲链接脚本语法的一篇咱们再逐行看它。笔者的工作目录是 /tmp/p23，您自己跑的话路径随意换。下面的命令块里咱们让模拟器跑九步拍快照，跑完拿 jq（读 JSON 的命令行小工具）把快照里的 pc 和三个寄存器挑出来看：

```console
$ cd /tmp/p23
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o sramb.o sramb.s
$ arm-none-eabi-ld -T f103.ld -o sramb.elf sramb.o
$ /home/charliechen/micro-forge/build/micro-forge run sramb.elf \
    --max-steps 9 --snapshot-json sramb_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → sramb_snap.json
$ jq '.cpu | {pc, r3: .regs.r3, r4: .regs.r4, r5: .regs.r5}' sramb_snap.json
{
  "pc": "0x0800001a",
  "r3": "0xaabbcc11",
  "r4": "0x000000cc",
  "r5": "0x000000cc"
}
```

咱们一个寄存器一个寄存器对数。r3 读回来的是 0xAABBCCDD 的位置上换过之后的样子：strb 只把最低一个字节换成了 0x11，前面的 AA、BB、CC 三个字节原样没动。字节访问改的就是字节，连邻居的一根汗毛都没碰，这就是咱们说的“能进能出”的进字。r4 是从 0x20000101 读的第二个字节，读到的数是 0xCC，ldrb 把它零扩展进了 32 位寄存器，高三位字节补的是 0。r5 是基址加了一之后再按字节读的，读的还是同一个 0xCC。小端咱们也顺路复习了一遍：0xAABBCCDD 摆进内存的时候，DD 住在低地址，所以第二个字节轮到的是 CC。

工程里这样的字节门天天在用。HAL 里管节拍频率的 uwTickFreq 是个单字节变量，它安安稳稳地住在 0x20000004。这个落点咱们在 map 文件（链接器生成的内存清单）里查得到，开头讲模板工程的那一章用的工程就是 project/0_template，它编出来的 map 里就有这一行。往后到链接与运行时站读 map 文件的那一页，咱们再细看怎么查。它平时就是被人一个字节一个字节地读写，咱们写它不用等也不用谁替它挪位凑对齐，这样的待遇是字节访问给的。

## 对齐的纪律：三种待遇

字节进出是自由的，对齐的纪律还是纪律，而且待遇分了三等。汇编那一篇（讲 Cortex-M3 内核与指令的那一章里，专门有一节说对齐）咱们真跑过边界，当时记的现象是这样的：单条访存的 ldr、str、ldrh、strh 这几家，Cortex-M3 对它们倒是网开一面，错了对齐也能算出对的数，代价是总线接口把它转成了几趟对齐的传输，多花几拍的工夫<RefLink id="3" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, 1.2.4 Bus Matrix" />。轮到 ldm、stm、push、pop 这样的多寄存器访存，错了对齐就直接进 UsageFault（用法故障异常）。今天咱们顺着材质的差异再添第三等：外设区连单条的错对齐都不保证了，那边的窗口是按词开的，错半格去敲的话，可能敲了个空。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用 DWT 的周期计数器计数，DWT_CYCCNT 的地址是 0xE0001004）。
要观察什么：咱们把同一条按字读的指令跑两遍，一遍是对齐的，另一遍咱们错开半格，两边咱们各数一遍拍数。咱们再往一处按词开窗的外设地址错半格发一次读，咱们看看它落不落空，这回的应答咱们也记下来。
预期现象：对齐的那一遍咱们一趟传输就完。错开的那遍被总线转成几趟对齐传输，咱们数出来的拍数要多出来。外设区错半格的那次读，咱们可能等来一个空的应答。
手册依据：Cortex-M3 r1p1 TRM 的 14.5.1 节写了错对齐的访问会被转成两趟或三趟对齐访问。外设区错对齐读出的下场，咱们翻过 RM0008 和 TRM，两边都没有给咱们明文，咱们对这一行的预期是按窗口宽度推出来的，咱们还没验证过它。
记录：咱们还没在开发板上验证过，这是留着的模板，跑通了随手填。
:::

::: warning
自己动手算地址的时候，别把字节缓冲区强转成 uint32_t 的指针去读，也别拿手工加出来的偏移当访问地址。前一种错的是对齐，后一种错的是边界，两样编译器都不替您拦。
:::

平常写 C 的时候咱们用不着操心这些。编译器守着的是自然对齐，四字节的成员坐在四字节的格子上，生成的访问天生就是对齐的。咱们会跟错对齐照面的地方，多半是自己伸手算地址的时候，所以上面的提醒值得记在心里。SRAM 这边说完了，它字节能进能出的性子、一步不用等的待遇，咱们都看过了。可是外设区的地址为什么连字节门都没有，往那些地址写进去的又到底是什么，这个问题咱们在这章开头点过一句，这一页也只摸到了边。下一页咱们到 [volatile 的根子](./05-volatile-root)上去，看看窗户这个说法是怎么立起来的。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="3.3.1 Embedded SRAM"
    quotes="The STM32F10xxx features up to 96 Kbytes of static SRAM. It can be accessed as bytes, half-words (16 bits) or full words (32 bits). The SRAM start address is 0x2000 0000."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="STM32F103x8/B datasheet"
    publisher="ST"
    year="2015"
    chapter="General description"
    quotes="72 MHz maximum frequency, 1.25 DMIPS/MHz (Dhrystone 2.1) performance at 0 wait state memory access"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.2.4 Bus Matrix"
    quotes="Unaligned accesses. The bus matrix converts unaligned processor accesses into aligned accesses"
  />
</ReferenceCard>
