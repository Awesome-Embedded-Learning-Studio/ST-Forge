---
title: 三种启动模式与 0 地址那扇窗
description: BOOT0 和 BOOT1 两个引脚在复位瞬间被锁存，0 地址的别名窗对准主 Flash、系统存储器还是 SRAM 就定了，这一页逐行讲清三行表，再看板上两个跳线帽的真实接法和系统存储器里那段出厂引导程序。
chapter: 5
order: 2
tags:
  - blue-pill
  - cortex-m3
  - boot
difficulty: beginner
---

# 三种启动模式与 0 地址那扇窗

[上一页](./01-what-reset-sets)咱们数完复位瞬间硬件定下的事，剩下的问题正好在这一页收尾，0 地址的窗由谁来拨，咱们这一页就讲 BOOT 引脚怎么定窗后接谁。[咱们在内存系统一章里有一页专门讲过这扇窗](../../03-memory/01-memory-map/03-boot-window)，咱们在那页里读过它的机关，0x00000000 底下并没有一块属于自己的存储，它其实是别名窗，窗后接的是谁，由 BOOT 引脚在复位瞬间采到的电平来定。而且那一页留了话，说烧录的流程牵扯到系统存储器里的引导程序，得等咱们走到启动这一章再讲。这一页兑现的正是这句话，从引脚讲到板上的跳线帽，再把窗后那段出厂程序的底细翻开。

## 三行表，逐行对

拨窗的开关表写在 RM0008 的 3.4 节 Boot configuration 里，RM0008 是 ST 为 F10x 系列写的参考手册。手册的 Table 9，咱们按 pdftotext 提取出来的原样贴在这里<RefLink id="1" preview="RM0008 Rev 21, 3.4 节 Boot configuration（Table 9）" />：

```text
   Boot mode selection pins
                                                 Boot mode                                      Aliasing
     BOOT1              BOOT0

        x                     0        Main Flash memory              Main Flash memory is selected as boot space
        0                     1        System memory                  System memory is selected as boot space
        1                     1        Embedded SRAM                  Embedded SRAM is selected as boot space
```

表里的 x 是“随便什么都行”的意思，所以这一行其实只看 BOOT0。咱们把三行翻成中文，一行一行地过：

| BOOT1 | BOOT0 | 启动的存储 | 窗对准谁 |
| --- | --- | --- | --- |
| 任意 | 0 | 主 Flash | 0x08000000 起的主 Flash |
| 0 | 1 | 系统存储器 | 0x1FFFF000 起的系统存储器 |
| 1 | 1 | 片上 SRAM | 0x20000000 起的 SRAM |

头一行是咱们的日常。咱们平时把 BOOT0 接 0，窗后接的就是主 Flash，您烧进去的程序是从这儿起的。RM0008 在同一节写了这档的别名方式，Flash 的内容两头都访问得到，一头落在 0x00000000 的地址上，另一头落在它自己的住址 0x08000000<RefLink id="1" />，所以上电取向量虽然走的是 0 地址，读到的其实就是 Flash 开头的两个词，栈顶的初值和复位向量一点没挪过地方。

第二行是串口烧录的门路。咱们把 BOOT0 接 1、BOOT1 接 0，窗后接的就是系统存储器，别名句里写明了它的住址是 0x1FFF F000（连接型产品除外，咱们手里的 F103 属于 RM0008 说的其他器件一类）<RefLink id="1" />。这块存储里住的是 ST 出厂固化的一段引导程序，它是什么、怎么进，咱们在这一页的后半段展开。

第三行咱们很少碰。咱们把 BOOT0 和 BOOT1 都接 1，窗对准的就是 SRAM。SRAM 有个生来的不便，RM0008 给 SRAM 档附了一句提醒，咱们照原文转述，从 SRAM 启动的时候，硬件不替您搬向量表，您得在应用程序的初始化代码里，用 NVIC 的向量表偏移寄存器（VTOR），把您要用的向量表搬进 SRAM 里去<RefLink id="1" />。因为 SRAM 的本体只挂在 0x20000000 上，0 地址的窗对准它之后，中断一来还是得按 VTOR 指的基址找向量表，搬家的活归软件做。咱们这门课不走从 SRAM 启动的路，认下它的存在就够了。

## 电平什么时候锁，向量从哪儿取

开关表的读法有了，咱们还得知道两根引脚上的电平是什么时候采的。RM0008 的三句话原文，咱们放进框里：

```text
The values on the BOOT pins are latched on the 4th rising edge of SYSCLK after a reset.
It is up to the user to set the BOOT1 and BOOT0 pins after Reset to select the required boot mode.
After this startup delay has elapsed, the CPU fetches the top-of-stack value from address
0x0000 0000, then starts code execution from the boot memory starting from 0x0000 0004.
```

咱们逐句对。头一句说的是，BOOT 引脚上的电平，在复位之后 SYSCLK（系统时钟）的第 4 个上升沿就锁下来了。第二句说的是，复位之后把 BOOT1 和 BOOT0 摆到想要的位置，是用户的事<RefLink id="1" />。咱们从 Standby（待机低功耗）模式唤醒的时候，硬件还会把两根引脚的电平重新采一次，待机期间的跳线也得保持在您想要的接法上。

锁存之后硬件做什么，第三句咱们接着说，启动延迟走完了之后，CPU 从 0x00000000 取栈顶的值，然后从启动存储的 0x00000004 开始执行<RefLink id="1" />。这两句话咱们在[处理器章编程模型篇讲复位后第一份快照的那一页](../../02-processor/01-programming-model/02-first-snapshot)见过硬件行为，在内存章见过窗的机关，到了这一页，窗对准的是谁，决定的就是这两次读取读的哪块存储的头 8 个字节。

这里有个您迟早会遇上的后果：

::: warning
BOOT 电平是复位瞬间锁存的，程序跑着的时候拨跳线，窗后仍是旧的接法。您把 BOOT0 拨到 1 想进串口烧录，芯片照旧跑的是老程序，头一个要检查的就是拨完之后按没按复位。
:::

## 板上拨窗的是两个跳线帽

手册里 BOOT 引脚怎么接外部电路，AN2586（ST 的 F10x 硬件开发入门应用笔记）在 4.2 节给了参考接法，每根引脚经一个 10 kΩ 的电阻上拉到 VDD，手册还注明了电阻值只是典型示例<RefLink id="4" preview="AN2586 Rev 8, 4.2 节 Boot pin connection（Figure 10）" />。咱们手里的标准 Blue Pill 用的是两个跳线帽的接法，电阻值跟参考图上的还不一样。原理图咱们拿 pdftotext 真读过，命令和读到的输出原样贴在这里。这块板子的原理图是社区流传版，板厂的原件咱们手里没有，所以读数以咱们手里的原理图为准。这段范围紧挨着别的图框，文本层顺手把邻近的几个字符（顶上两行的 GND，行内的 A、R5、1、2）也带了出来，咱们不掐头去尾，把这些也照实贴给您：

```bash
pdftotext -layout .refs/boards/blue_pill_schematic.pdf - | sed -n '27,34p' | sed 's/[[:space:]]*$//'
```

```output
                                                                                                                                                                                                                               GND
                                                                                                                                                                                                                               GND
                           RESET                          R3                 1       2          R4                                                     LED
                                               BOOT0                                                       BOOT1                             VCC3V3    D2
A                                                                            3       4                                                                                                                                                                                     A
               REST        C2                       100K,0603                5       6         100K,0603                                                             R5
                                                                                                                                                                                                                                 1
                                                                                                                                                                                                                                 2
```

这几行把左边的复位电路也带了进来，两个跳线的接法都带到了。咱们再把这一角放大成图逐线追过一遍，看到的是这样的接线，两个跳线共用一个 2×3 的排针（丝印上标的是 Header 3X2，旁边注的是 BOOTx设置），BOOT0 走的是左列，BOOT1 走的是右列，它们各自经一个 100K 的电阻（R3 和 R4）串到排针中排的脚上，每列的顶脚（1、2 脚）接的是 VCC3V3，底脚（5、6 脚）接的是地。咱们把跳线帽拨到靠 VCC3V3 的那一挡，这时电阻就把引脚往电源的方向拉，读到的就是 1，拨到靠地的那一挡，拉的就是地，读到的就是 0。AN2586 的参考图用的是 10 kΩ 的上拉，咱们这块板没照参考图来，拿的是 100K 串在引脚和跳线之间的接法，办的事倒是一样的，都是给引脚一个确定的电平，免得它悬空了没人管。

BOOT1 在芯片上跟 PB2 共用的是同一根引脚，数据手册的引脚表里写的名字就是 PB2/BOOT1<RefLink id="3" preview="DS5319 Rev 20, 引脚定义表，PB2/BOOT1" />，所以这颗芯片上 PB2 不能挪作他用，板上这个 100K 的电阻把它接到跳线上，出厂的帽子插在哪一挡，咱们从原理图上看不出来，所以动手拨之前，咱们还是看一眼实物最稳。这两根引脚的分量也不一样，三行表里只有 BOOT0 是三行都参与的，BOOT1 只在 BOOT0 为 1 的时候才参与表决，所以板上咱们常拨的帽子只有 BOOT0 的，BOOT1 的帽子一般不动。

## 窗后那段出厂程序

咱们把 BOOT0 拨到 1 之后，窗对准的系统存储器里住的是什么，PM0075（ST 的 F10x Flash 编程手册）在信息块的一节写得清楚，咱们照原文转述，系统存储器是用在系统存储器启动模式下的，这块区域是保留给 ST 使用的，里面装的是引导程序，它靠的是 USART1 串口给 Flash 重新编程，由 ST 在生产的时候写好，防的也是误写误擦<RefLink id="2" preview="PM0075 Rev 2, Overview 一节的信息块条目" />。RM0008 的 3.4 节里也有一段嵌入式引导程序的介绍，咱们读到的写法是，中容量的器件（咱们的 F103C8T6 就算中容量），靠的是 USART1 来激活引导程序<RefLink id="1" />。

这段程序有多长、住在哪儿、跑起来用什么时钟，AN2606（ST 讲系统存储器启动模式的应用笔记，Rev 71）在讲 F10xxx 的第 21 章里有一张配置表，咱们把跟您有关的几条挑出来。固件的大小是 2 KB，从地址 0x1FFFF000 起存放。系统时钟跑的是 24 MHz，由锁相环从内部的 RC 振荡器倍频得到，手册写明了它不需要外部晶振也能跑<RefLink id="5" preview="AN2606 Rev 71, 21.1 节 Bootloader configuration（Table 46）" />。咱们用的收发脚是 USART1 的 PA10 和 PA9，串口的格式是 8 位数据、偶校验、1 位停止位，它还借 SysTick 计时器来自动测您发来的波特率。

它的任务，AN2606 在开篇的引言里一句话交代了，就是把应用程序通过某个可用的串行外设下载进内部 Flash<RefLink id="5" />。进了这段程序之后发生什么，咱们梳理成一条线，依据是 AN2606 第 21 章的选择流程图，再加上讲 USART 烧录协议的 AN3155。复位进了自举模式之后，它扫的是 USART1 的接收脚，等您发来 0x7F 这个同步字节，它拿这个字节的时长算出波特率，算完回的是 0x79 的应答字节，意思是随时可以收命令了<RefLink id="6" preview="AN3155 Rev 22, 0x7F 同步字节与 0x79 应答" />。进了自举模式，它要做的头一件事是把时钟、GPIO、独立看门狗（IWDG）和 SysTick 各自初始化一遍，这个顺序是 AN2606 的选择流程图上写的。咱们把这个进门流程画成图：

```mermaid
flowchart LR
    R["BOOT0=1 BOOT1=0 时复位"] --> I["引导程序初始化<br/>时钟、GPIO、IWDG、SysTick"]
    I --> W["扫 USART1 收 0x7F"]
    W -->|收到| A["测波特率<br/>回 0x79 应答"]
    W -->|等不到，继续扫| W
    A --> C["收命令<br/>擦写 Flash"]
```

::: warning
这段引导程序的串口格式是 8 位数据加偶校验，您拿普通串口终端按常见的 8 位数据无校验去连，它是不会回 0x79 的。烧录工具（比如 STM32CubeProgrammer 的串口模式）会替您把校验配好，咱们自己敲终端试验的话，校验位切的是 even 才连得上。
:::

咱们这一页讲的进门流程，兑现的是内存章那页承诺的前半截，怎么进自举程序、怎么握手。进门之后擦除和写入的命令一条条怎么发，咱们这门课不再往下展开，真要烧录的时候，您交给 STM32CubeProgrammer 这类工具，让它替您走完整趟就够了。

电脑上能验的咱们都验完了，这段程序的真身只存在于芯片出厂时写好的 2 KB 里，咱们电脑上没有它的镜像，所以在真板上留一个实验：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，还要一根 USB 转串口的线，接到板的 PA9 和 PA10）。
要观察什么：咱们把 BOOT0 的跳线帽拨到 1、BOOT1 保持 0，按了复位键之后再从串口发一个 0x7F。
预期现象：咱们应当在串口上收到一个字节 0x79，因为手册写明了引导程序测完波特率就回这个应答，串口的格式是 8 位数据、偶校验、1 位停止位。
手册依据：AN2606 Rev 71 的 21.1 节 Table 46 写了引脚和串口的格式。AN3155 Rev 22 写明了同步与应答的字节对，咱们发 0x7F，收到的应当是 0x79。
记录：咱们还没在开发板上验证过，空的模板留在这里，等您把收到的字节填进来。
:::

## 三行的落点

咱们回头把三行收拢一下，它们的用途在咱们这门课里分量不一样。头一行是您天天在用的，第二行是没带调试器时的退路，第三行咱们基本只在做实验的时候碰。这一页把 BOOT 引脚怎么定窗认完了，下一页咱们就顺着头一行走进 Flash，把启动文件一行一行地读，看看复位向量指到的第一个 C 环境之前的代码都做了什么。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.4 Boot configuration"
    quotes="The values on the BOOT pins are latched on the 4th rising edge of SYSCLK after a reset || After this startup delay has elapsed, the CPU fetches the top-of-stack value from address 0x0000 0000, then starts code execution from the boot memory starting from 0x0000 0004 || Boot from system memory: the system memory is aliased in the boot memory space (0x0000 0000), but still accessible from its original memory space (0x1FFF F000 in other devices) || When booting from SRAM, in the application initialization code, you have to relocate the vector table in SRAM using the NVIC exception table and offset register"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx embedded Flash memory programming manual"
    publisher="ST"
    year="2012"
    chapter="Overview，信息块的 System memory 条目"
    quotes="System memory is used to boot the device in System memory boot mode. The area is reserved for use by STMicroelectronics and contains the boot loader which is used to reprogram the Flash memory using the USART1 serial interface. It is programmed by ST when the device is manufactured, and protected against spurious write/erase operations"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319)"
    publisher="ST"
    year="2025"
    chapter="引脚定义表"
    quotes="PB2/BOOT1"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="AN2586: STM32F10x hardware getting started"
    publisher="ST"
    year="2022"
    chapter="4.1 Boot mode selection, 4.2 Boot pin connection, 4.3 Embedded boot loader mode"
    quotes="Figure 10 shows the external connection required to select the boot memory of the STM32F10xxx || Resistor values are given only as a typical example"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="AN2606: Introduction to system memory boot mode on STM32 MCUs"
    publisher="ST"
    year="2026"
    chapter="Introduction, 21 STM32F10xxx devices（Table 46, Figure 29, Table 2）"
    quotes="Its main task is to download the application program to the internal flash memory through one of the available serial peripherals || 2 Kbytes, starting from address 0x1FFFF000 contain the bootloader firmware || The system clock frequency is 24 MHz using the PLL || The system clock is derived from the embedded internal high-speed RC. No external quartz is required for the bootloader execution || Pattern 1: Boot0(pin) = 1 and Boot1(pin) = 0"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="AN3155: USART protocol used in the STM32 bootloader"
    publisher="ST"
    year="2026"
    chapter="第 1 章 USART bootloader"
    quotes="the bootloader code begins to scan the USARTx_RX line pin, waiting to receive the 0x7F data frame || Using this calculated baud rate, an acknowledge byte (0x79) is returned to the host, who signals that the STM32 is ready to receive commands"
  />
</ReferenceCard>
