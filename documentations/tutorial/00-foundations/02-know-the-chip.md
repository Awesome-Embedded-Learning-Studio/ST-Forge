---
title: 认清这颗芯片与这块板：ST、ARM 和三本文档
description: 牌子归 ST、脑子归 ARM 的那层关系怎么分，STM32F103C8T6 的编号怎么读，出了事该翻哪本文档，Blue Pill 板上那几桩冤案又是怎么来的。
chapter: 0
order: 2
tags:
  - blue-pill
difficulty: beginner
---

# 认清这颗芯片与这块板：ST、ARM 和三本文档

上一页[这门课讲什么](./01-course-map)把整条课程路线摊开了，咱们把架构定成了主轴，理由咱们在那边说过：架构定的行为跨内核通用，换一颗芯片也跟着咱们走。这一页咱们办一件动手的事：把手里这块板认清楚。您得知道焊在板子上的是什么、谁造的它，往后出了麻烦才知道该翻哪本书，这是后面每一章都要回来对照的底子。这一页咱们一行代码不写，翻的是文档和板子本身。

## 认清这颗芯片

咱们从牌子说起。咱们手里这颗芯片叫 STM32，牌子挂的是 ST 的名号，也就是 ST 的全称意法半导体。可它最核心的那颗处理器，ST 自己是造不出来的，那是 ARM 公司设计的。咱们得把牌子归牌子、脑子归脑子的两码事分开。很多人折腾了大半年 STM32 也没把这层分清，出了问题只能拿关键词去搜索引擎里赌运气，咱们接下来把这层关系一层一层看明白，把出了问题该翻哪本书一并交代清楚。

咱们从最外层往里数。最外层的 ST 是厂商意法半导体，它家 32 位的单片机产品线叫 STM32。再往里数一层的话，F1 是主打性价比的主流系列，内核用的就是 Cortex-M3。F103 是 F1 里被增强过、能跑到 72 MHz 的子系列。最里头的那层 C8T6，才是咱们这块板子上焊着的具体型号。

```mermaid
flowchart LR
    ST[ST 意法半导体<br>造芯片的厂商] --> STM32[STM32<br>它的 32 位单片机产品线]
    STM32 --> F1[F1 系列<br>主流性价比线]
    F1 --> F103[F103 子系列<br>跑到 72 MHz]
    F103 --> C8T6[C8T6 具体型号<br>咱们板子上这颗]
    ARM[ARM 公司<br>只设计内核] -.提供 Cortex-M3 内核.-> F1
```

图上外圈是 ST 的一层层产品分类，咱们顺着虚线看过去，虚线那头是另一家：Cortex-M3 内核是 ARM 公司设计的，ST 拿了授权，把它包进了自己的芯片。

C8T6 这串字符是这块芯片的身份证，咱们拿着数据手册把每位念一遍。`C` 说的是 48 个脚，`8` 说的是 64 KB Flash，`T` 说的是 LQFP 封装（四边各伸一排脚的贴片封装），`6` 说的是能在 -40 到 85 ℃ 下干活<RefLink id="1" preview="DS5319 Rev 20, 第 7 节 Ordering information scheme：C = 48 pins、8 = 64 Kbytes of Flash memory、T = LQFP、6 = -40 到 85 °C" />。这几个数咱们不用背，后面咱们会反复拿它们和数据手册核对，咱们查出来、咱们对上号了，才算真的认下了这块板子。

至于 Blue Pill 的这个名字，它压根不在这串编号的体系里，是社区里流传最广的一款 STM32 最小系统板的名字：蓝色的小长条，像极了电影里那颗蓝色药丸，名字就在社区里传开了。咱们真正学的是焊在上面的那颗 STM32F103C8T6，Blue Pill 只是它最常见的一块载板。把这层想透了，咱们就不会再纠结自己的板子明明是黑的、怎么也叫 Blue Pill。市面上还有 CS32 一类兼容芯片做的克隆板，咱们光看板型几乎分不出差别，辨别这件事咱们只在这里带过、不做系统适配，心里有数就够了。

### 发动机和整车：Cortex-M3 不是 STM32

有个比喻笔者觉得一针见血：Cortex-M3 是干活的发动机，STM32 是装了发动机的整车。

咱们从发动机这一半看起。Cortex-M3 是 ARM 公司设计的 CPU 内核，咱们把它单独拿出来看，它干的只有取指令、做运算、响应中断这几样，GPIO、串口、Flash 一样都不在它的身上，一台光秃秃的发动机，装不到车上啥也干不了。再看装车的那一半。ST 干的事，是买下发动机的授权，在它外面包上了 Flash、SRAM、GPIO、USART、定时器、ADC、时钟电路这一大堆外设，封成一颗拿来就能用的芯片，能直接开走的整车才叫 STM32。

分清这俩为什么要紧？因为出了问题，咱们该翻的书完全不一样。咱们把分工表抄在下面，后面每章出了麻烦，咱们都回到这里找对的文档，别再拿搜索引擎赌了：

| 咱们碰上的麻烦 | 该翻的文档 | 凭啥是它 |
| --- | --- | --- |
| 程序跑飞、栈爆了、中断进不去、进 HardFault（程序出错时被拽进去的兜底异常） | Armv7-M 架构手册、Cortex-M3 技术参考手册 r1p1、ST 的 PM0056 | 这些是**内核**、ARM 那一侧定的行为 |
| GPIO 怎么配、USART 波特率寄存器写啥、定时器在哪 | RM0008（STM32F103 参考手册），翻 GPIO and AFIO 那一章 | 这是 ST 加的**外设** |
| 能接几伏、引脚在哪个脚、Flash 到底多大 | STM32F103 数据手册（DS5319） | 这是芯片的**电气和物理**属性 |

内核那三本咱们再多交代一句，因为这三本看着像重复的，其实各管一段。Armv7-M 架构手册是 ARM 给整个 Cortex-M 家族定的规范书，编程模型、指令、异常这些架构层的行为它说了算<RefLink id="2" preview="ARM DDI 0403E.e，Application Level Programmers' Model 等各章，定义整个 Cortex-M 家族共用的编程模型" />。Cortex-M3 技术参考手册 r1p1 是 ARM 专门写咱们这颗内核的实现细节的，流水线、总线接口这些这一代硬件怎么落地，咱们翻它来查<RefLink id="3" preview="ARM DDI 0337E，Cortex-M3 r1p1 Technical Reference Manual，讲这颗处理器的实现：寄存器组、流水线、存储器映射" />。PM0056 则是 ST 替自家芯片配的 Cortex-M3 编程手册，把内核行为按 ST 文档的口径重新整理了一遍，咱们在 ST 的文档体系里查内核的时候，从它入手咱们最省事<RefLink id="4" preview="PM0056 Rev 7, 2.3.2 节：Hard fault 是异常处理中出错、或任何异常机制都管不了时触发的异常，固定优先级 -1" />。

表格里的分工也正是这门课结构的缩影：讲架构主线的那几章，咱们翻的都是内核那边的手册，讲外设的那几章翻的才是 RM0008。咱们数下来一共五本，往后翻得最勤的其实就三本，标题说的也就是它们：RM0008 咱们拿它查外设，PM0056 咱们拿它查内核，数据手册咱们拿它查电气和物理。剩下的 Armv7-M 和 r1p1，咱们查内核细节的时候备着当参照。

## 它就是一台计算机，只是被塞进了一颗芯片里

很多人下意识地把单片机当成玩具，笔者刚接触那会儿也这么想。其实它就是一台完整的计算机，只不过个头小、被塞进了一颗芯片里。咱们把这颗小计算机跟您桌上的电脑对一对位置：写代码用的存储是 Flash，程序就烧在它 64 KB 的空间里，干的活跟电脑上的硬盘一样。运行时的变量住在 SRAM 里，只分到 20 KB 的地盘、小得可怜，后面写代码咱们得天天惦记它。CPU 是那颗最高跑到 72 MHz 的 Cortex-M3<RefLink id="7" preview="DS5319 Rev 20, 概述 Features：72 MHz maximum frequency, 1.25 DMIPS/MHz" />。主板上分发信号的总线，在它身上分成了 AHB、APB1、APB2 三条，名字咱们到[内存系统那一章摊地址地图的时候](../03-memory/01-memory-map/)再挨个认。至于咱们外接的键盘、网卡这些外部设备，对应的正是 GPIO、USART、SPI、I2C。

把这层对应关系立起来了，后面咱们每学一个外设，都知道它在咱们这颗小计算机里当哪个零件。USART 就是给这颗小计算机装的嘴和耳朵，让它跟电脑一个字节一个字节地说话。等外设那一章把嘴和耳朵接通了，咱们天天靠它看 `printf` 的输出。

这里咱们顺着往下问一句：CPU 到底是怎么控制这些外设的？咱们给它的答案就是内存映射四个字。CPU 把每个外设的控制旋钮，都映射成了内存里的某个地址，往那个地址写个数，就等于咱们拧了一下旋钮。这就是为什么咱们后面会看到 `GPIOC->BSRR = ...` 这样的代码：它看着是在写内存，骨子里驱动的却是硬件。这层封装咱们到[内存系统那一章](../03-memory/)再把整张 4GB 的地图摊开看，F103 各个外设落在地图的哪个区段、GPIOC 的地址怎么手算核对，都在[那一章讲 F103 落位的页面](../03-memory/01-memory-map/02-f103-on-the-map)里。眼下只要留个印象：往一个像地址的东西写数，咱们就能驱动硬件了。

## Blue Pill 的冤案：灯不亮、串口空白、板子没反应

芯片认完了，咱们把板子上的几桩常见冤案摆出来。这几件事咱们每个新手都碰得上，碰上的时候人多半会冤枉板子，其实板子自己是好的。咱们把板子的核心参数抄在下面，后面咱们要反复回来对：

- 64 KB Flash
- 20 KB SRAM
- 72 MHz 主频
- 3.3 V 供电（USB 的 5 V 进板子后，被板载稳压器降了下来）
- 板载一颗 PC13 指示灯

板载那盏 LED 怎么点都不亮，多半不是板子坏了。这盏灯是低电平点亮的，讲 GPIO 的那一章咱们正面收拾它。根子在接法上：LED 的正极接到 3.3 V，负极经限流电阻接到了 PC13。咱们把 PC13 拉到低电平，电流才有了通路，灯也就亮了。所以网上那些写着输出高电平点亮 LED 的代码，咱们直接搬过来，灯纹丝不动地杵在那儿，还容易冤枉板子坏了。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们用眼睛看灯就行，调试器咱们都不用接）。
要观察什么：等咱们学过 GPIO 会控制引脚了，咱们把 PC13 拉到低电平和高电平各试一次，看看这盏板载灯的反应。
预期现象：咱们拉低电平的时候灯亮，拉高电平的时候灯灭，接法是正极接的是 3.3 V，负极经电阻接的是 PC13，跟正文说的一样。
手册依据：咱们查 DS5319 Rev 20 的引脚定义表，查到的是 PC13-TAMPER-RTC 这个脚名，脚注 5 写明了它的吸收电流上限是 3 mA、输出模式限 2 MHz，咱们这盏灯靠灌电流点亮，落在了这个限内。LED 的具体接法来自板子自身的原理图，ST 的文档里没有这块克隆板的电路图，这个说法咱们到真板上见了才算数。
记录：待填的模板，咱们还没在开发板上验证过。
:::

咱们板子上那个 micro-USB 口，接的是 USB 外设，不接咱们要用的串口。咱们插上它、打开串口工具，看到的多半是一片空白，咱们新手最容易在这儿怀疑人生，`printf` 的输出根本不会从 USB 口出来。咱们想看串口，得另接一根几块钱的 USB-TTL 模块（把串口信号转成 USB 的小转接板）到 PA9/PA10，也就是 USART1 的两个脚上，这也是咱们这门课调试阶段离不开 USB-TTL 的原因。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，再添上一根咱们要用的 USB-TTL 模块）。
要观察什么：咱们把 micro-USB 口插上电脑、打开串口工具看一眼，再换上咱们的 USB-TTL 接 PA9/PA10 对比一遍。
预期现象：咱们插 micro-USB 那边看到的是一片空白，因为那个口接的是 USB 外设，串口输出得另走 USB-TTL 的路。
手册依据：DS5319 Rev 20 的引脚定义表里 PA9、PA10 是 USART1 的脚，板上 USB 部分的接法来自社区流传的原理图，咱们到真板上见了才算数。
记录：待填的模板，咱们还没在开发板上验证过。
:::

代码明明下进去了，板子愣是没给咱们反应。咱们碰上这类情况，头一个该查的就是 BOOT0 那个跳线。芯片上电后从哪儿启动由它说了算：咱们想走串口或 USB 烧录，把跳线拨到 1 就对了，芯片会进内置系统存储器里的引导程序，ST 给这套出厂固件专门写了应用笔记 AN2606<RefLink id="5" preview="AN2606 Rev 71：系统存储器启动模式下，芯片运行出厂固化在 system memory 里的 bootloader，USART1 是 F103 的烧录口之一" />。咱们拨回 0，芯片就会从 Flash 里把自己的程序跑起来。咱们这门课走 ST-Link（ST 出的调试烧录器）的 SWD（它跟板子之间两根线的调试接口）烧录，BOOT0 咱们平时留在 0 就行，固件下进去了、板子却没动静的经典事故，多半就是哪回拨去 1 之后忘了拨回来。0 地址上那个别名窗怎么翻转，到[内存系统那一章讲 0 地址启动别名的那一页](../03-memory/01-memory-map/03-boot-window)咱们再对着开关表看，BOOT0 接的就是这片启动选择，启动与时钟那一章咱们再从时钟那半边接着讲。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们拿镊子拨 BOOT0 跳线就行）。
要观察什么：咱们把 BOOT0 拨到 1 复位一次，咱们再把它拨回 0 复位一次，看看板子前后有什么不一样。
预期现象：拨 1 时芯片进系统存储器里的引导程序，咱们下的程序没动静，拨回 0 之后咱们的程序照常跑起来。
手册依据：AN2606 Rev 71 写了系统存储器启动模式下芯片运行出厂固化在系统存储器里的 bootloader，0 地址别名窗的说法由内存系统那一章的启动别名页交代。
记录：待填的模板，咱们还没在开发板上验证过。
:::

还有电平的事要交代：STM32 走 3.3 V 逻辑。引脚里多数标了 FT（5 V 容忍），咱们把数字信号直接接到 5 V 上也不碍事<RefLink id="6" preview="DS5319 Rev 20, 引脚定义表脚注 2：FT = 5 V tolerant" />。但 PA0 到 PA7、PB0/PB1 这批挂着 ADC 的脚不是 FT，咱们要是直接灌 5 V 进去，轻则读数错乱、重则把脚烧了，FT 也只救得了数字信号，别指望它扛 5 V 的供电。比它更容易漏的是共地：STM32 跟任何外部器件之间必须共地，咱们接线时地不接到一块儿，再标准的信号也读不到。具体接线参考在环境篇的硬件附录里，这批脚的电气含义，讲 GPIO 的那一章会说全。

## 合上文档

这一页没有可跑的代码，咱们在电脑前就能把文档核对清楚，板子上的部分留了实验槽位。咱们合上这篇文档，试着不查资料回答几个问题：这门课的主轴是什么，换一颗芯片哪些能跟着走？`STM32F103C8T6` 里，哪部分是 ARM 设计的内核、哪部分是 ST 加的外设？程序跑到一半 HardFault，该翻哪本书？想把 PC13 那盏灯点亮，该输出高电平还是低电平？然后拿起板子，咱们把 PC13 指示灯、SWD 四线焊点（SWDIO、SWCLK、3.3 V、GND 四根线）、micro-USB 口的位置，挨个地认一遍。有一处卡住了，就翻回上面相应的段落再看一遍，咱们别急着往下走。

下一页咱们说这门课怎么给每个知识点标验证范围：哪些事咱们在电脑上就能验，哪些事咱们得请模拟器来验，哪些必须上咱们手里的真板。那套标签逐条对起来的时候，头一批对上的就是这一页咱们认下的三本文档和这几桩冤案。全章的自检排在那一页的末尾，咱们到那儿一起做。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet, DS5319 Rev 20"
    publisher="ST"
    year="2023"
    chapter="第 7 节 Ordering information scheme"
    quotes="Pin count: C = 48 pins || Flash memory size: 8 = 64 Kbytes of Flash memory || Package: T = LQFP || Temperature range: 6 = Industrial temperature range, -40 to 85 °C"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    chapter="第 A2 章 Application Level Programmers' Model"
    quotes="This chapter gives an application-level view of the Armv7-M programmers’ model."
  />
  <ReferenceItem
    id="3"
    author="ARM Limited"
    title="Cortex-M3 Technical Reference Manual, r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="第 2 章 Programmer's Model"
    quotes="Read this chapter to learn about the processor register set, modes of operation, and other information for programming the processor."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual, Rev 7"
    publisher="ST"
    chapter="2.3.2 Exception types"
    quotes="A hard fault is an exception that occurs because of an error during exception processing, or because an exception cannot be managed by any other exception mechanism. Hard faults have a fixed priority of -1."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="AN2606: STM32 microcontroller system memory boot mode, Rev 71"
    publisher="ST"
    chapter="引言与各芯片条目"
    quotes="The system memory boot mode... bootloader, stored in the internal boot ROM (system memory) of STM32 devices"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet, DS5319 Rev 20"
    publisher="ST"
    chapter="引脚定义表脚注"
    quotes="FT = 5 V tolerant."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet, DS5319 Rev 20"
    publisher="ST"
    year="2023"
    chapter="概述（Features）"
    quotes="72 MHz maximum frequency, 1.25 DMIPS/MHz (Dhrystone 2.1) performance at 0 wait state memory access"
  />
</ReferenceCard>
