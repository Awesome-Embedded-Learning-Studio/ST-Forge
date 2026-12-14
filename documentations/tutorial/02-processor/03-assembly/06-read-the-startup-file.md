---
title: 读启动文件：把 Reset_Handler 读下来
description: 这一章的验收时刻。咱们把黄金模板启动文件里的 Reset_Handler 原样搬过来裸读一遍，圈出来的每个名字都回到这一章认过的名单上，再合上文档把整章自检一遍。
chapter: 2
order: 6
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 读启动文件：把 Reset_Handler 读下来

[上一页](./05-alignment)咱们亲手错过一次对齐，两种下场都看清了。到了这一页，咱们要交这一章的手艺活。验收的标准咱们在这一章的导览页领过，[指令地图那一页](./01-instruction-map)开头又复述了一遍：翻开一段反汇编能顺着读下来。这一页咱们拿一段最有分量的真代码来验收，它就是黄金模板的启动文件 `startup_stm32f103xb.s`。这个文件是 ST 写的 CMSIS 模板原件，住在 STM32CubeF1 的 CMSIS 模板目录里，咱们翻 CMakeLists 就能对上，工程链接时引的正是它。复位以后咱们这颗芯片执行的头一个函数叫 Reset_Handler，这一页咱们把它整个读下来。

读它的家伙什咱们这一章已经备齐了。指令名单、方括号里的寻址花样、捎在指令里的移位、参数与寄存器的分工，这一页咱们挨个用得上。[调用约定那一页](./04-calling-convention)的末尾还留了一个边角：Reset_Handler 把 r0 到 r4 当草稿一路使下来，保存的事一件没做，当时咱们只说了它有这个特权，为什么有没细说，这一页正好把它落地。

## 裸读一遍，圈出读不懂的地方

咱们把 Reset_Handler 的正文原样搬过来。您头一遍什么都不查、裸着往下读，读到哪个名字卡住了，咱们就顺手把它圈下来：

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

裸读下来您圈出来的大概会分成几路。`_sdata`、`_edata`、`_sidata` 这些下划线打头的名字是一路，bcc 这个咱们没见过面的助记符是一路。SystemInit 和 __libc_init_array 是从外面交进来的符号，咱们把它们归成一路。指令这一头您可以放心，它们全都出在这一章的名单上，咱们数不出一个新助记符。bcc 咱们算它半个新面孔，它的全称是 branch if carry clear，咱们看到标志 C 一旦清零它就跳，cmp 加 bcc 连起来咱们念作无符号的小于就回头<RefLink id="1" preview="ARM DDI 0403E.e, A7.3 条件码表：CC 即 Carry clear，C == 0，对应无符号小于" />。名字都认得了，剩下的活是把它当程序读。整个函数的骨架，咱们画成图摆在这里：

```mermaid
flowchart TB
    A[复位，进 Reset_Handler] --> B[bl SystemInit]
    B --> C[把 .data 的初值从 Flash 拷进 SRAM]
    C --> D[把 .bss 清成零]
    D --> E[bl __libc_init_array 跑全局构造]
    E --> F[bl main 进入咱们的世界]
    F --> G[bx lr 预备 main 不回来的场合]
```

## 对表复盘

重头戏咱们放在拷贝那一段，咱们从字面量池讲起。`ldr r0, =_sdata` 这样的三连，r0、r1、r2 各装一个地址，咱们在[寻址方式那一页](./02-addressing-modes)认过：等号后面跟大常数的写法，汇编器把常数存进 .text 尾巴上的字面量池，再让指令用 PC 相对的方式去取。这里的常数咱们不手算，链接脚本把符号算好了交到咱们手上。`_sdata` 和 `_edata` 圈出 .data 段在 SRAM 里的起点和终点，`_sidata` 记着这批初值在 Flash 里的原住址。这几个名字咱们追到底，出处是链接脚本和段的摆法，后面的启动与时钟再正面讲，咱们在这里把指令读对就行。

真正的搬运由 CopyDataInit 和 LoopCopyDataInit 这对搭档来干，咱们一段段看。CopyDataInit 的头两行是寄存器偏移访存，咱们认得。头一行的 `ldr r4, [r2, r3]` 从源基址加下标的地方取一个词，下一行的 `str r4, [r0, r3]` 写到目的基址加下标的地方，跟咱们在 addr.s 里写过的 `ldr r5, [r1, r3]` 一个模子。`adds r3, r3, #4` 干的是下标走步的活，咱们这一步跨过四字节，正好一个词的宽度。LoopCopyDataInit 的三行是循环的骨架，咱们挨个念：`adds r4, r0, r3` 算出下一个要写的地址，然后咱们用 `cmp r4, r1` 拿它跟 `_edata` 比一比到没到头，没到的话 `bcc CopyDataInit` 这一下就回头。因为咱们数过步长是四、起点又是 `_sdata`，所以头一个不再小于 `_edata` 的地址恰好是 `_edata` 本身。到那一步咱们看见 cmp 把 C 算成 1，bcc 的条件就不成立，循环就算念完了。这个骨架咱们练单步表的时候见过太多次，只是当时的主角是咱们自己的小程序，这一回换成了 ST 的真代码。

清零那一段咱们把 FillZerobss 挑出来看。咱们用 `str r3, [r2]` 存进去一个词，然后咱们拿 `adds r2, r2, #4` 把基址往前挪四步。合体形态咱们这一章刚认过，就是[寻址方式那一页](./02-addressing-modes)认过的后索引写回 `str r3, [r2], #4`，一条指令就顶了上面的两条。ST 的启动文件用的是朴素的两条写法，效果咱们看着一样，读起来反而更直白。同一件事的两种写法摆在真代码里，咱们都认得，这就够了。

开头的 `bl SystemInit` 咱们单独交代一句。它在 ST 的模板里是留给系统初始化的钩子，咱们在黄金模板里看到的 SystemInit 却是个只剩一条 bx lr 的空壳，真配时钟的活是 main 里的 SystemClock_Config 干的，[编程模型那一章五十万步快照里 clock 报的 64 MHz](../01-programming-model/02-first-snapshot)，就是它跑过的证据。至于空壳的来由、还有时钟怎么从 8 MHz 的 HSI 配到 64 MHz，答案都归启动与时钟那一章讲给咱们。

收尾的三行各有各的去处。`bl __libc_init_array` 把 C 全局构造的活干了，凡全局对象的构造函数，跑 main 之前是它替咱们挨个调的。`bl main` 带咱们进自己的世界。末尾的 `bx lr` 预备的是 main 不该回来的场合：此时 LR 里装的还是咱们认过的复位值 0xffffffff，这是复位后没人设置过的默认值，落不到任何可执行的地址上，所以它是一条没有去处的路。您看，main 真敢回来的话，咱们这一跳就落不到任何函数上。

## 没有调用方的函数

调用约定那一页留的那个边角，咱们现在能看全了。重读一遍它的正文：r0 到 r4 它一路当草稿使了下来，push 和 pop 咱们一个都没找着。它的特权这回能说全了。调用约定护的是调用方，这一点咱们都念过了，可咱们翻遍整个文件也找不到 Reset_Handler 的调用方，所以谁也不用它护。它调用的 SystemInit、__libc_init_array、main 照样在约定之内办事，出格的数来数去只有它自己。在它之前咱们没有谁要传参数、要保现场，在它之后各归各的约定，它就站在这个没人的位置上。

## 剩下的事，归启动与时钟

拷贝 .data 与清 .bss 的完整故事、弱符号怎么让 Default_Handler 顶班、向量表怎么摆进 Flash 的最前面，这些内容咱们这页都不展开，留给后面的启动与时钟正面讲。咱们在这里验收的只有一件事：名单够不够用。裸读下来咱们能懂个八九不离十，验收就算过了。

立场咱们也在这里挑明。咱们不拿汇编写程序，可非写不可的场合是真实存在的：启动代码、RTOS 的上下文切换、掐着周期算的时序测量，这些地方 C 递不出咱们要的保证。等咱们讲到 RTOS，会亲眼看到 PendSV 的切换代码只能用汇编写。PendSV 是 Cortex-M 里专门留给 RTOS 换任务用的那个异常，到时候咱们自然会跟它照面。读是咱们的常态，写是偶尔的特例，特例真的出现时咱们已经有了手艺。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题：

- 962 条真固件指令里有多少个不同的名字？四类各占多少条、哪两类占了大头？
- `ldr r4, [r1, #8]!` 与 `ldr r5, [r1], #4` 这两条，取数的地址差在哪、写回差在哪？
- a[i] 的读取落到指令上是哪一条？乘四的放大花了几条指令的钱？
- 前四个参数走哪、第五个走哪？r0 和 r4 的保存责任分别在谁手上？
- 错对齐的单条 ldr 和多寄存器 ldm，真芯片上各是什么下场？平时是谁在替咱们守对齐？
- 启动文件里 `ldr r4, [r2, r3]` 和 `str r3, [r2]` 各干的是什么活？后一条的两条写法合起来等价于咱们认过的哪种寻址？

然后咱们动三次手，每回咱们都在纸上做好预言，再拿重跑的单步表或快照来对答案：

1. 把 strlen_main.c 里的串换成五个字符的串，预言 r4 的终值和总步数，重跑单步表对答案。
2. 给 addr.s 的后索引指令把 #4 换成 #8，预言 r1 的终值再跑一遍。
3. 把串换回原来的 `"M3"`，再把 my_strlen 里的 push 和 pop 删掉、返回改成 bx lr，r4 照用，然后重跑一遍。程序多半照常收了工，因为 main 的代码恰好不指望 r4，可快照里的 r4 会停在 2，正好是这两个字符的长度，被调方把自己的下标漏在了别人的寄存器里。约定被违反了之后多半不当场发作，它会等下一个真用 r4 的调用方出现才炸。咱们把没炸的场面亲眼看见，比背十遍规则记得牢。

哪一问答不上来的话，咱们就翻回对应的小节再读一遍，问题跟小节是一一对应的。

::: tip 三层验证
- 🖥 电脑：普查管线、idx.c 与 sumargs.c、caller.c 的编译反汇编、push 与 stmdb 的编码对照，咱们全在开发电脑上真跑，贴的是真输出。
- 🔬 模拟器：本章主验证层。addr.elf 的寻址单步表、bshift.elf 的移位对照、strlen.elf 从 C 进汇编的二十七步、错对齐的两条访问，咱们全在 micro-forge 里真跑，快照即证据。
- 🔌 真板：错对齐 ldm 的 UsageFault、UNALIGN_TRP 拦人的效果、bl 写进 LR 的末位 1，等咱们把板子接上亲手看。
:::

处理器本体到这就收了整站的工，三章咱们一起走完了。编程模型那一章咱们认了寄存器、看了复位后跑出的头一份快照，流水线那一章咱们看了三级流水线怎么让取指、译码、执行同时在场，这一章咱们能读懂反汇编、也写得出小函数了。962 条指令里认熟的一小把名字、方括号里的寻址花样、捎在指令里的移位、函数之间的分工合同，这些就是咱们从处理器本体带走的东西。

下一站咱们去内存系统，课程地图上它排在处理器本体后面。4GB 的地址空间怎么划，[4GB 的地图那一页](../../03-memory/01-memory-map/01-4gb-map)已经在等着咱们，位带是怎么回事也有[专门的一页](../../03-memory/01-memory-map/04-bit-band)，一条 store 到 GPIO 的完整旅程，[那一页](../../03-memory/02-bus-matrix/04-journey-of-a-store)替咱们从头铺开讲。咱们手里的 ldr 和 str 到了那里要换一张大地图看，启动文件的逐行细读、异常压栈的八个字，后面也各有各的主场等着咱们。咱们下一站见。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="A7.3 Conditional execution；A7.7.12 B"
    quotes="0011 CC Carry clear Less than C == 0 || B<c> <label> Branch causes a branch to a target address."
  />
</ReferenceCard>
