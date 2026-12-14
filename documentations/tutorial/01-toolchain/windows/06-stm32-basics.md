---
title: STM32 基础导览：这些概念去主线哪几站学
description: 把环境篇一路用到的概念拢成一张地图，内核、寄存器组、内存映射、时钟树各归主线哪一站哪一页，启动与时钟归启动与时钟站，您照着地图决定从哪一块补起。
chapter: 1
order: 6
tags:
  - toolchain
  - windows
difficulty: beginner
---

# STM32 基础导览：这些概念去主线哪几站学

上一页[调试](./05-debugging)收工的时候，您已经能用 GDB 连到板子上，您能把固件停在 main 里单步走，变量的值您也看得见。咱们走到这儿，Windows 线上的工具您都摸熟了。其实环境篇一路用下来的时钟、寄存器、内存映射这几个词，笔者在前五页都是按够用就行的标准一带而过，完整的机制咱们一直留着没展开。这一页咱们把这些词拢成一张概念地图，每个词指到主线讲它的地方，您读完知道该往哪里翻，这一页的活就算干完了。

## 这颗芯片是谁：内核与外设的分工

`STM32F103C8T6` 这个名字咱们可以分三层来念：ST 的 F1 系列是它所属的产品线，F103 是它在系列里的子系列，48 脚封装、64 KB Flash 的 C8T6 是您买到的具体那颗。它的大脑 Cortex-M3 是 Arm 设计的处理器核，周围一圈 GPIO、USART 和定时器是 ST 自己加的外设。您查资料也得跟着这层分工走：查内核行为时翻 Arm 的手册，查外设寄存器时翻 ST 的 RM0008，查引脚电气时您翻数据手册。三本手册各自管什么，序章的[认清这颗芯片与这块板](../../00-foundations/02-know-the-chip)那一页交代过了，至于整门课为什么拿处理器架构当主轴、外设压到后面当案例讲，序章的[课程地图](../../00-foundations/01-course-map)也给您摊开过。

内核本身怎么干活，这件事归主线的[处理器本体站](../../02-processor/)管。处理器本体站里咱们一共放了三章，管的都是处理器核：寄存器组与编程模型清点处理器摊给软件的全部家当，三级流水线看这些家当怎么被取指、译码、执行串起来干活，ARM 汇编上手带您认流水线上跑的指令。您在环境篇里只是拿 GDB 瞄过一眼的世界，咱们到时候在那里把它逐项看清楚。

## 寄存器组：GDB 里那一排名字的正式名单

您在上一页调试时敲过 `info registers`，GDB 给您报回来一排名字，您看到 r0 到 r12 排成一排，SP、LR、PC 和 xPSR 也排在您面前。这些名字各自管什么，R13 这个编号底下为什么藏着主栈指针与进程栈指针两把 SP，答案住在处理器本体站的[寄存器名单与两个栈指针](../../02-processor/01-programming-model/04-register-roster)那一页，那边除了这十六个带编号的，还有一小撮要靠 MRS 和 MSR 才够得着的特殊寄存器，您要用 MRS 读它们、用 MSR 往里写，笔者在那边都给您逐个点过名。笔者建议您从那一章的开头读起，[开机第一张快照](../../02-processor/01-programming-model/02-first-snapshot)是更顺的起手处。名单您认全之后，您在调试器里看到的每个数就都能叫出名字了。

## 内存映射：84 KB 的芯片，4 GB 的门牌

您手里的 Blue Pill 带 64 KB Flash 和 20 KB SRAM，您的程序住在 `0x08000000`，您的全局变量住在 `0x20000000`，编译收尾时您跑的 `arm-none-eabi-size` 那行表量的是这两块还剩多少。您把两块真存储加起来也只有 84 KB，可芯片的地址地图画到了 4 GB，中间差的量级有五万倍。地址在这里是门牌号，不代表内存的真实尺寸，至于 4 GB 怎么分区、F103 住人的那几处怎么一层一层加法加到寄存器的门牌上，您要补的这些归主线内存系统站的内存映射全景一章：地图本身在[一张 4GB 的地图](../../03-memory/01-memory-map/01-4gb-map)那一页摊开，F103 的落位在[F103 在地图上的落位](../../03-memory/01-memory-map/02-f103-on-the-map)那一页手算核对，GPIOC 为什么是 `0x40011000` 就是那里算清的。

地图上还有两处值得您专门去翻。一处是 0 地址：[0x00000000 是一扇窗](../../03-memory/01-memory-map/03-boot-window)那一页讲了它自己没有存储，BOOT 引脚在复位瞬间决定窗后接的是谁，处理器上电取向量取的就是这里。另一处是位带：[位带](../../03-memory/01-memory-map/04-bit-band)那一页教您用一条普通写指令改单个位。另外咱们在[代码走读导览](./03-code-walkthrough)里提过一句，您配外设之前得把它的时钟打开，您不开时钟的话，写进寄存器的数不生效，这件事的根子在内存系统站总线矩阵一章的[时钟使能的前置性](../../03-memory/02-bus-matrix/05-clock-gating)那一页，那边对着地址把开时钟与写寄存器的顺序验过一遍。

## 时钟树：64 MHz 只是够用的最小配置

咱们把内部 8 MHz 的 HSI（芯片自己带的那个 8 MHz 时钟源）除以 2 喂给 PLL（一个把频率翻倍再送出去的倍频器），PLL 替咱们乘上 16，配出来的是 64 MHz 的 SYSCLK（整个芯片共用的系统主频），这是够跑通的最小配置。完整的时钟树比这热闹：HSI 和板载晶振送来的 HSE 两个时钟源怎么选，PLL 怎么配，SYSCLK 之后怎么经 AHB、APB1、APB2 三条总线一级一级分频送到各个外设，APB1 为什么不能超过 36 MHz，主频提上去之后 Flash 为什么要插等待拍。这一整套归主线的启动与时钟站，启动与时钟站里的[时钟树一章](../../05-boot-and-clock/02-clock-tree/)已经摊开了。您点进去之后，时钟源怎么选、PLL 怎么配、总线怎么分频、等待拍怎么插，每一项都有页面带着您对着算。手册里还写着几个您迟早要碰上的数：AHB 和 APB2 两条域的上限是 72 MHz，APB1 的上限只有 36 MHz<RefLink id="1" preview="RM0008 Rev 21, 7.2 节 Clocks" />，Flash 的等待拍分零、一、二这三档，SYSCLK 不超过 24 MHz 时您免交等待拍，24 到 48 之间您要插一拍，48 到 72 之间您要插两拍<RefLink id="2" preview="RM0008 Rev 21, 3.3.3 节 Embedded Flash memory" />。模板的 64 MHz 落在要插两拍的那一档，这些数您眼下把 64 MHz 当够用的最小配置来用就行，至于每个数怎么对着 RCC（管全片时钟开关的那个控制器）的寄存器算出来，咱们得到时钟树一章摊开了才算这笔数。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们拿调试器读寄存器就行）。
要观察什么：烧完模板固件之后，咱们读 RCC 的时钟配置寄存器，再核对调试器报出来的 SystemCoreClock。
预期现象：咱们读回来的分频与倍频位组合，应当对得上 HSI 除二、PLL 乘十六的路子，咱们读的 SystemCoreClock 报 64000000，理由是模板 SystemClock_Config 写下的那组参数。
手册依据：RM0008 Rev 21 第 7.3.2 节 RCC_CFGR 的位定义，PLL 的倍频选择位您也在同一张寄存器里找得到。
记录：待填的模板，笔者在 Windows 线上还没把这些读数放到真板上验过。
:::

## 从上电到 main：中间还隔着一截

您按 F5 启动调试的时候，固件其实已经自己跑了一小段了。处理器上电之后、执行到您的 main 之前有一截路：硬件从 0 地址取向量定下第一跳，启动文件里的 Reset_Handler 把全局变量的初值从 Flash 搬到 SRAM，SystemInit 把时钟的底子配上，最后才轮得到您的 main 开跑。这截路归主线的启动与时钟站，复位时硬件定了哪些事、启动文件怎么逐行读、变量初值从哪来，这三件事您在[从复位到 main 一章](../../05-boot-and-clock/01-from-reset-to-main/)各有一页可翻。全局变量的初值在链接脚本里怎么摆位、搬运的数又怎么对着 map 文件核对，这两问链接与运行时站的[链接脚本与 map 文件一章](../../06-linking-and-runtime/02-linker-script-and-map/)替您答。

## HAL 三步套路：往后每个外设都用它

模板里配 PC13 的那几行，走的是配任何 HAL 外设都通用的三步：您把外设的时钟打开，您把配置结构体填好，最后您调 `HAL_xxx_Init` 把配置写进寄存器。这个套路每一行为什么这么写，咱们在前面的[代码走读导览](./03-code-walkthrough)已经送去过主线对应的页面了，咱们这里就不重复。往后到讲外设的各站，每个外设咱们都会走两条轨：一条轨用 HAL 快速落地，另一条轨把 HAL 替您做掉的寄存器操作摊开给您看，您把两条轨对着看下来，才知道每一句 HAL 到底省掉了什么。那是后面外设各站的事，这一页您对三步的顺序有个印象就够。

## 一张地图收拢

```mermaid
flowchart LR
    A["内核怎么干活"] --> S1["处理器本体站：寄存器组、流水线、汇编"]
    B["寄存器名单"] --> S1
    C["地址与门牌"] --> S2["内存系统站：内存映射全景、总线矩阵"]
    D["时钟使能"] --> S2
    E["时钟树全貌"] --> S3["启动与时钟站：时钟树、复位与启动"]
    F["上电到 main"] --> S3
    G["段的摆法与 C 运行时"] --> S4["链接与运行时站：链接脚本、map 文件"]
```

图您不用背下来，哪天您在环境篇之外遇到一个陌生的词，您回到这里对着图把它的站找出来，翻开对应页的导览接着读就行。整门课每一页怎么标实验的验证范围，序章的[这门课怎样标实验的验证范围](../../00-foundations/03-verification-levels)有一篇说明，您看到页面上的实验记录块时可以翻它，弄清验证层这一栏标的是什么意思。

Windows 线上您还剩最后一页没走。您往后接传感器、接屏幕，用到的就不止板子和调试器了，[硬件准备](./07-hardware-appendix)那一页把扩展模块给您列了一遍。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2 Clocks"
    quotes="The maximum frequency of the AHB and the APB2 domains is 72 MHz. The maximum allowed frequency of the APB1 domain is 36 MHz"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3 Embedded Flash memory"
    quotes="0 wait states, if 0 < SYSCLK <= 24 MHz || 1 wait state, if 24 MHz < SYSCLK <= 48 MHz || 2 wait states, if 48 MHz < SYSCLK <= 72 MHz"
  />
</ReferenceCard>
