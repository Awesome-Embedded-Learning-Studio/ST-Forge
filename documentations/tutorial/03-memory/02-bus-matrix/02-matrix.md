---
title: 矩阵：取指不排队，数据才要排
description: RM0008 里的总线矩阵名单怎么落到 C8T6 这颗芯片上，I-Code 为什么绕开矩阵直通 Flash，轮转仲裁怎么排班，DMA 和 RCC 又坐在哪儿。
chapter: 3
order: 2
tags:
  - blue-pill
  - memory
difficulty: beginner
---

# 矩阵：取指不排队，数据才要排

上一页咱们把内核伸出来的三个口认完了，咱们在页尾留下的问题还悬着：System 口出了内核，真会一头接到 GPIO 上吗？咱们已经看过答案的一半了，接的不是。您和这些从设备的中间还站着一座总线矩阵（BusMatrix），咱们这一页就去认它，看它把哪些主人、哪些从设备连到了一起，取指为什么从它旁边绕了过去，DMA 又凭什么能在它上面排班。

## 四位主人，四位从设备

三个口出了内核，接下来连的是谁呢？咱们把 RM0008（ST 的 STM32F10x 参考手册，文档号 RM0008）的第 3.1 节请出来，它把话说得很直白：咱们看到的低、中、高和超大容量器件，它们的主系统由四位主人和四位从设备组成，中间的路是多层 AHB（multilayer AHB，一层协议上并排跑多条 AHB 总线的架构）铺的<RefLink id="1" preview="RM0008 Rev 21, 3.1 节 System architecture" />。

咱们把主人的名单念给您听，它是内核的 D-Code 口和 System 口，名单上还坐着 GP-DMA1 和 GP-DMA2 的两个席位，GP 说的是 general purpose，通用 DMA 的意思。从设备的名单咱们也念一遍，里面有内部的 SRAM 和内部 Flash，还有 FSMC 的席位（Flexible Static Memory Controller，管外挂存储的控制器），还有 AHB 到 APB 的桥，全部的 APB 外设都接在了桥后面，桥的细节咱们下一页再细看<RefLink id="1" preview="RM0008 Rev 21, 3.1 节，四位主人与四位从设备的名单" />。

名单上的名字咱们得逐位对到自己这颗芯片上。您手里这块 C8T6 是中等容量器件，咱们翻它的数据手册，DMA 一栏写的是一支 7 通道的 DMA 控制器，咱们从头到尾只数出一支<RefLink id="2" preview="STM32F103x8/B 数据手册，2.3.13 节 DMA：7-channel DMA controller" />。也就是说 GP-DMA2 是高密度器件才带的配置，咱们这颗芯片的矩阵上没有它的座位，坐着的只剩 D-Code、System 和 DMA1 三位主人。从设备那边也有一个名字咱们认个脸熟就走，它说的是 FSMC，跟 DMA2 的脾气一样，也是高密度器件才加进来的，而且到了大容量也只有 100 脚和 144 脚的封装能把它引出来<RefLink id="3" preview="STM32F103x8/B 数据手册，2.2 节 Full compatibility throughout the family 与 Table 3：FSMC 在 100 和 144 脚封装" />，咱们这颗中等容量的 C8T6 压根没带它。

三位主人、两位还在这颗芯片上的从设备，再加上咱们还没细看的桥，咱们画成图是这么一副样子。图里 I-Code 的线您留意一下，它没进矩阵的名册，咱们下一节就说它：

```mermaid
flowchart LR
    CORE["Cortex-M3 内核"]
    IC["I-Code 口"]
    DC["D-Code 口"]
    SYS["System 口"]
    DMA1["DMA1<br/>7 条通道"]
    BM["总线矩阵<br/>轮转仲裁"]
    FLASH["内部 Flash"]
    SRAM["内部 SRAM"]
    BR["AHB 到 APB 的桥<br/>APB1 与 APB2 挂在后面"]
    CORE --- IC
    IC -. 直通 .-> FLASH
    CORE --- DC
    CORE --- SYS
    DC --> BM
    SYS --> BM
    DMA1 --> BM
    BM --> FLASH
    BM --> SRAM
    BM --> BR
```

## I-Code 为什么不在名单上

主人的名单上咱们找不到 I-Code 的名字，咱们可别当成手册漏写了。RM0008 给 I-Code 的说法咱们念给您听，它把内核的指令总线连到 Flash 存储器的指令接口上，预取就在直连的线上干<RefLink id="1" preview="RM0008 Rev 21, 3.1 节 ICode bus：直连 Flash 指令接口" />。咱们看得明白，它压根没进过矩阵的名单。

这一步绕行是 F103 给流水线的停顿问题买的单。停顿的道理咱们在这儿立起来：流水线一拍接一拍地取指、执行，取指要是断了供，流水线就得停了工去等它，这一拍就空转了。咱们替它想一步：要是取指也走矩阵，那它就得跟 DMA 排到了同一个班里，DMA 一忙起来的时候，轮转仲裁就可能把取指排到了后面，停顿就这么混进咱们的程序里了。F103 的修法是干脆绕开排队，咱们看到 I-Code 从内核直通 Flash 接口，不过矩阵、不排班，DMA 再忙也抢不走取指的路。

代价咱们也看得见。直通道够得着的只有 Flash。咱们要是把函数搬进 SRAM 里跑，取指就得挤 System 的道，跟外设访问、DMA 搬货一起排队了。SRAM 跑代码为什么慢、慢成什么样，存储器物理那一章[咱们数过的是 Flash 的等待拍](../03-memory-physics/02-wait-states)，SRAM 取指这一边的慢法那一页还没有数，把函数搬进 SRAM 执行的实验排在链接与运行时那一章，慢多少的量测排在更后面用 DWT 周期计数器量节拍的那一页，两步都到齐了咱们才亲眼看它慢多少。

## 轮转仲裁：谁也没有特殊的位置

矩阵自己的脾气，RM0008 记了一句，咱们念给您：仲裁用的是轮转算法（Round Robin），一圈一轮地换，谁也没有特殊的位置<RefLink id="1" preview="RM0008 Rev 21, 3.1 节 BusMatrix：Round Robin 仲裁" />。咱们想想这正是矩阵存在的理由：多位主人共享的是同一批从设备，上了道的占着道，没上道的等着，总得有个大家公认的排法。轮转的排法对每位主人一视同仁，这一圈让给了别人，下一圈就轮到它了。

不过排队这件事咱们眼下还看不见，因为此刻矩阵上干活的只有内核一位主人，道是空的。真跑的总线 trace 排在[一条 store 的完整旅程](./04-journey-of-a-store)那一页，到那儿咱们能亲眼看到矩阵对每一笔访问当场放行。等第二位主人上了班，排队才有了对象。

咱们在这儿只给第二位主人报个名字，它的名字是 DMA。它在矩阵上占着独立的主设备席位，它的名下排着七条通道，能替 CPU 搬内存和外设之间的货，CPU 睡着的时候它也能把活干完。有一个身份咱们值得记一笔：DMA 控制器自己的寄存器组住在 0x40020000，咱们在 RM0008 的存储器映射表里能看到，它其实跟 RCC 一起住在 AHB 段上，两位的访问都不用过桥<RefLink id="4" preview="RM0008 Rev 21, 3.3 节存储器映射，Table 3：DMA1 在 0x4002 0000" />。所以它一身兼两角，CPU 配置它的时候它是从设备，它开工搬货的时候它又成了矩阵上的主人。它的主场在外设那一章，那一页的标题就叫矩阵上的第二位主人，咱们这一章只认它在矩阵上的座位。

## RCC 为什么不在桥后面

还有一位住户咱们得单独看一眼，它的名字是 RCC（Reset and Clock Control，复位和时钟的控制器，全片时钟的开关都在它手里）。它的门牌是 0x40021000，门牌说的就是它在存储器映射里占下的那一段地址，咱们在 RM0008 的存储器映射表里看到它落在 AHB 段上，跟 DMA1 排在了同一张表里<RefLink id="4" preview="RM0008 Rev 21, 3.3 节存储器映射，Table 3：RCC 在 0x4002 1000" />。咱们拿 APB 的两个窗口对它：APB1 的窗口是 0x40000000 到 0x4000FFFF，咱们在里面望不见它，APB2 的窗口从 0x40010000 往后一段，咱们在里面也没有找到它。它就住在 AHB 的干线上，访问不过桥。

这话咱们听着像设计意图，咱们能拿门牌对出来的事实是：RCC 住的是 AHB，它自己的访问不过桥。咱们把这个位置放在心上，因为它对咱们后面要做的事很要紧，管分时钟的总开关要是躲在桥后面，连开个门都得排在别人的后面。下一页咱们就看[两座桥给 APB 立的限速](./03-bridges-and-mount-table)，再往后还有一页专门说时钟使能的前置性。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们用调试器配合着看）。
要观察什么：咱们让 DMA1 搬一批数据，同时咱们用调试器反复读程序计数器，只要它的读数一路往前挪，就说明内核的取指一直在往前走。
预期现象：咱们按手册的口径推，I-Code 是直通 Flash 而不进矩阵的，取指不该因为 DMA 在搬货而停住，所以程序计数器也就一路往前挪了。
手册依据：RM0008 Rev 21 的 3.1 节，咱们在里面能读到 I-Code 直连 Flash 指令接口那句，还有 BusMatrix 用 Round Robin 仲裁的那句。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.1 System architecture"
    quotes="In low-, medium-, high- and XL-density devices, the main system consists of four masters: the Cortex-M3 core DCode bus (D-bus) and System bus (S-bus), GP-DMA1 & 2 (general-purpose DMA), and four slaves: internal SRAM, internal Flash memory, FSMC, AHB to APBx (APB1 or APB2), which connect all the APB peripherals || ICode bus: This bus connects the Instruction bus of the Cortex-M3 core to the Flash memory instruction interface. Prefetching is performed on this bus. || BusMatrix: The BusMatrix manages the access arbitration between the core system bus and the DMA master bus. The arbitration uses a Round Robin algorithm."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="STM32F103x8/B datasheet"
    publisher="ST"
    year="2015"
    chapter="2.3.13 DMA"
    quotes="The flexible 7-channel general-purpose DMA is able to manage memory-to-memory, peripheral-to-memory and memory-to-peripheral transfers."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="STM32F103x8/B datasheet"
    publisher="ST"
    year="2015"
    chapter="2.2 Full compatibility throughout the family，含 Table 3"
    quotes="additional peripherals like SDIO, FSMC, I2S, and DAC, while remaining fully compatible with ... FSMC (100 and 144 pins)"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3 Memory map, Table 3"
    quotes="0x4002 1000 - 0x4002 13FF: Reset and clock control RCC || 0x4002 0000 - 0x4002 03FF: DMA1"
  />
</ReferenceCard>
