---
title: ARMv7-M 与 Cortex-M3：一份规范和一颗内核
description: 指令集架构和微架构各管什么、ARMv7-M 合同写下了哪些条款、Cortex-M3 在同一张地址地图上备了哪三个总线口，以及 load/store 纪律和 Thumb-2 混合编码给后面的单步表埋下的两条线。
chapter: 2
order: 1
tags:
  - blue-pill
  - cortex-m3
difficulty: beginner
---

# ARMv7-M 与 Cortex-M3：一份规范和一颗内核

这一章咱们要认的家当是十六个带编号的寄存器、一小撮特殊寄存器，外加处理器的两种操作模式。咱们开数之前垫一层底，因为 ARMv7-M 和 Cortex-M3 被咱们天天混着用，分不清的话，查处理器的问题时就会拿错手册，内核的事翻到外设手册那一头去。咱们在下面把两个词各管什么讲清，顺手也认下哈佛结构和 load/store 的概念，它们在后面的单步表里要反复露面。

## 合同叫 ARMv7-M，房子叫 Cortex-M3

咱们要分清的是两码事，一份叫指令集架构的合同，一份叫微架构的施工方案。课程总览那一篇把 ST 和 ARM 比成了整车厂和发动机厂，咱们往发动机里再看一层，里面套着的就是上面两层。指令集架构回答的是软件可以依赖什么，寄存器怎么编号、每条指令的语义、异常怎么进出，这些条款全都写进了合同。微架构回答的是合同怎么盖，流水线几级、总线怎么接，同一种合同能盖出不同的房子，施工上的细节合同一概不管。

咱们这颗内核的合同叫 ARMv7-M。名字的三段各有来历，ARM 是定合同的公司名，v7 是第七版的编号，M 对应的词是 microcontroller，它从起草那天起面向的就是单片机。架构手册在前言里写明了，Armv7-M 是为微控制器实现引入的架构档位，而且只执行 Thumb 指令<RefLink id="1" preview="ARM DDI 0403E.e, A1.2 与 A1.2.1 节：Armv7-M profile for microcontroller implementations, Thumb-only" />。合同的正本叫 Armv7-M Architecture Reference Manual，咱们手里的版本编号是 ARM DDI 0403E.e，往后凡是软件能依赖什么的问题，咱们翻的都是它。

Cortex-M3 是按合同盖起来的一栋房子，咱们翻的是它的技术参考手册 r1p1，文档编号用的 ARM DDI 0337E。手册的特性清单头一条写明，处理器核实现的是 ARMv7-M 架构<RefLink id="2" preview="ARM DDI 0337E, 1.2 节：The processor core implements the ARMv7-M architecture" />。施工的细节它也一并报了，流水线是三级的，取指令和数据读写还有能同时走的哈佛式接口<RefLink id="3" preview="ARM DDI 0337E, 1.2 节特性清单：Thumb-2 指令集、Harvard 处理器架构、三级流水线" />。

合同的这一侧还有两个近亲，咱们顺手认下。架构手册里的条款写得明白，ARMv7-M 的实现加上 DSP 扩展条款，新的名字就叫 ARMv7E-M，加进来的指令在指令明细里逐条标着 v7E-M<RefLink id="4" preview="ARM DDI 0403E.e：An Armv7-M implementation that includes the DSP extension is called an Armv7E-M implementation" />。比它更精简的还有 ARMv6-M 档位，同样是只跑 Thumb 的微控制器档位，手册把它指去了自己的架构手册<RefLink id="5" preview="ARM DDI 0403E.e 对 Armv6-M Architecture Reference Manual 的交叉引用" />。市面上哪颗内核配哪版合同的问题，咱们手里的手册没有逐颗写明，咱们就不替手册下断言了，咱们把合同归合同、房子归房子地记，分清两层就够用了。

ST 在这里面的角色是买下 ARM 盖好的房子，外面自己盖外设的楼。分工咱们手里有实物为证，内核和内核私有的外设，ST 单独出了一本 PM0056 来写<RefLink id="6" preview="PM0056 Rev 7, 1.3 节：三级流水线哈佛架构的处理器介绍" />，ST 自己盖的那部分归 RM0008 参考手册管。咱们在处理器各页问的为什么，答案都住在合同和内核手册的页子里，翻外设手册是翻不到的。

::: warning 手册别翻错
咱们以后查寄存器的时候，得挑对地方。R0 到 R15、xPSR、CONTROL 这些内核的东西，咱们去 PM0056 和架构手册查，GPIO、RCC 这些 ST 的外设，咱们去 RM0008 查。拿外设手册查内核寄存器的做法，反过来也是一样的白费劲。
:::

## 同一张地图，三个总线口

合同和房子分清了，咱们接着认哈佛结构。经典的冯诺依曼结构里，指令和数据共用的是一套内存、一条通路，取指令和取数据就只好排起了队。哈佛结构是反着来的，指令和数据各走各的存储和通路，两头就能同时干活了。Cortex-M3 走的是折中的路，而且它恰好把折中做在咱们已经见过的两个层面上。

在合同的层面上，它给指令和数据画的是同一张不分家的 4GB 地址地图。摊开细认的活儿咱们留给[内存映射一章](../../03-memory/01-memory-map/01-4gb-map)，咱们在那儿把八个分区从头到尾排成一张全图，指令取的地址和数据访问的地址共用同一个编号系统<RefLink id="3" preview="ARM DDI 0337E, 1.2 节：Harvard interface enabling simultaneous instruction fetch with data load/store" />。在施工的层面上，内核侧备了三个总线口，取指令的和取数据的能同时出门。咱们把三个口画成图：

```mermaid
flowchart LR
    subgraph Core["Cortex-M3 内核（施工层面）"]
        I["I-Code 口<br/>只管指令和向量表的取"]
        D["D-Code 口<br/>只管代码区的数据读写"]
        S["System 口<br/>剩下的系统区访问都归它"]
    end
    M["总线矩阵"]
    F["Flash"]
    R["SRAM"]
    I --> M
    D --> M
    S --> M
    M --> F
    M --> R
```

三个口怎么分工，技术参考手册在总线矩阵的一节写得清楚，I-Code 总线专管的事是从代码区取指令和取向量表，D-Code 总线专管对代码区的数据读写和调试访问，System 总线管系统空间的取指、数据和调试访问，三条都是 32 位的 AHB-Lite 总线（ARM 定的一种片上总线规范，口上的每次传输都按它走）<RefLink id="7" preview="ARM DDI 0337E, 1.2.4 节：ICode、DCode、System 三条总线的分工" />。PM0056 把同一副样子也描述了一遍，用的说法是三级流水线配哈佛架构<RefLink id="6" preview="PM0056 Rev 7, 1.3 节：3-stage pipeline Harvard architecture" />。三个口出了内核怎么接到 Flash 和 SRAM 上，[总线一章](../../03-memory/02-bus-matrix/01-three-ports)到时候咱们走一遍。总线矩阵怎么给它们排队，是总线站再往后一页的事，这里咱们把口认下，回头对号就省劲了。

咱们写底层代码的人为什么关心三个口？因为单步表里马上有两个现象，根都扎在口的分工上。取指令和取数据走不同的口，所以它们能同时进行，Flash 顺着这层并行给指令取指配了一套预取缓冲，咱们还没用到的指令，它就替咱们取出一小批放在半路上等着。施工上的解释[内存物理一章](../../03-memory/03-memory-physics/03-prefetch-buffer)有专页算，咱们在处理器各页记得口不止一个、能并行就并行，就够用了。

## RISC 和 load/store：一条看得见的纪律

RISC 这个词咱们躲不开，ARM 的全名里就带着它，Reduced Instruction Set Computer 说的是精简指令集计算机，x86 那类 CISC（复杂指令集计算机）正好是它的反面。名头底下的说法各家有各家的，落在咱们手里的其实是一条看得见的纪律，运算的地方只在寄存器之间，内存里的数要经 ldr 搬进寄存器，算完了再经 str 送回去。纪律的行话叫 load/store 架构，意思是只有 load 和 store 两类指令碰得了内存。

纪律空口说咱们不服，好在它是马上能验的。稍后咱们拿模拟器跑一张单步表，把一小段汇编逐条执行的每一步都拍成快照。到时候咱们盯着表数一遍，表里没有一条指令对内存里的数直接做加法，加法走的都是寄存器，破例的记录一次都没有。单步表的主角身份从[开机第一张快照](./02-first-snapshot)起，咱们到那儿亲手数。

Thumb-2 咱们也在这儿认一下。架构手册写明的条款是 ARMv7-M 只执行 Thumb 指令<RefLink id="1" preview="ARM DDI 0403E.e, A1.2.1 节：Armv7-M only supports execution of Thumb instructions" />，Cortex-M3 实现的 Thumb-2，编的是 16 位和 32 位两种编码的混合体<RefLink id="3" preview="ARM DDI 0337E, 1.2 节：Thumb-2 (ISA) subset consisting of all base Thumb-2 instructions, 16-bit and 32-bit" />。混合编码咱们到单步表里能看见它的真身，多数指令是 16 位宽的，PC 一步走的就是 2 字节，个别指令是 32 位宽的，PC 一步走的就是 4 字节。CPU 靠什么分辨下一条指令的宽度，这个问题牵扯的是流水线，处理器站后面有专门的流水线一章，咱们到那儿再算。

垫底到这儿就齐了。咱们手里现在有四样东西，一份叫 ARMv7-M 的合同，一颗按合同盖出来的 Cortex-M3，一条运算不出寄存器的 load/store 纪律，外加 16 位和 32 位混编的 Thumb-2。名单本身的开数放在下一页，[开机第一张快照](./02-first-snapshot)里咱们看硬件上电那一刻亲手往寄存器里搬了什么。全章的自检问题收在最后一页的末尾，咱们到那儿合上文档答题。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="A1.2 / A1.2.1"
    quotes="Arm has introduced the Armv7-M architecture profile for microcontroller implementations || Armv7-M is a Thumb-only profile with a new system level programmers' model || Armv7-M only supports execution of Thumb instructions"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="1.2 Features"
    quotes="The processor core implements the ARMv7-M architecture"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="1.2 Features"
    quotes="Thumb-2 (ISA) subset consisting of all base Thumb-2 instructions, 16-bit and 32-bit || Harvard processor architecture enabling simultaneous instruction fetch with data load/store || Three-stage pipeline"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="DSP extension"
    quotes="An Armv7-M implementation that includes the DSP extension is called an Armv7E-M implementation"
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="交叉引用"
    quotes="For information about the Armv6-M architecture profile, see the Armv6-M Architecture Reference Manual"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="1.3"
    quotes="The Cortex-M3 processor is built on a high-performance processor core, with a 3-stage pipeline Harvard architecture"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="1.2.4 Bus Matrix"
    quotes="ICode bus. This is for instruction and vector fetches from code space. This is a 32-bit AHB-Lite bus || DCode bus. This is for data load/stores and debug accesses to code space || System bus. This is for instruction and vector fetches, data load/stores and debug accesses to system space"
  />
</ReferenceCard>
