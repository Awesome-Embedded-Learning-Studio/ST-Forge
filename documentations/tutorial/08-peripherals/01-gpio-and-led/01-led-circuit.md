---
title: 板载 LED 的电路
description: Blue Pill 上那盏灯接在哪个脚、为什么写 0 才亮。这一页从原理图读出 3.3V 经 D1 和 510 欧的 R2 到 PC13 的接法，再用数据手册里 PC13 的电流限制解释这块板为什么选灌电流点亮。
chapter: 8
order: 1
tags:
  - blue-pill
  - gpio
difficulty: beginner
---

# 板载 LED 的电路

这一页咱们回答两个问题：板上的灯接在哪个引脚，为什么咱们写 0 它才亮。[黄金模板一章讲 main.c 的那一页](../../00-foundations/05-golden-template/04-firmware-and-main)把那一行点灯的代码读过了，咱们当时知道它开局把灯拉灭的。[序章认清这颗芯片与这块板的那一页](../../00-foundations/02-know-the-chip)留了一句话，说这盏灯为什么低电平才亮要留给 GPIO 的章来讲，咱们在这一页用原理图和数据手册把它正面讲完。灯亮起来要经过的东西有三样，就是电源、限流电阻和引脚的接力，咱们一样一样认过去。

## 原理图上读出来的接法

咱们手里的板子是标准 Blue Pill，它对应的电路图是社区流传版的 Blue Pill 原理图。咱们用 pdftotext（把 PDF 转成纯文本的命令行工具）把图转成文本，读出 LED 相关的几行：

::: details pdftotext 读到的原理图原文
下面几行是 pdftotext -layout 转出来的节选，省略号是咱们略掉的部分，原来的列位咱们没有照搬。有一处来历咱们得交代清楚，图纸的文本层排布是错乱的，节选里咱们能看到的那行 LED灯，D2可编程 的中文标注跟渲染出来的图对不上，图上接 PC13 的可编程灯编号是 D1，咱们编号以渲染图为准，正文里的 D1、D2、R2、R5 都取自图上的元件标号：

```output
                                                                                          VCC3V3    D2
...
                                                                                                   510R,0603
                                                                                        LED
                                                                                               BOOTx设置                       LED灯，D2可编程
...
                   104,0603                                                                                                 PC13          2
```
:::

渲染出来的图上，接 PC13 的这盏灯编号是 D1，咱们在图上能读到它的标注 LED_PC13，它串的限流电阻是 R2 的 510 欧，一头接 3.3V 的电源轨（图上标着 +3V3），另一头的网络名叫 PC13，落在 48 脚的 LQFP 封装（LQFP48）的 2 号脚上。另一盏 D2 干的是电源指示灯的活，咱们读到的标注是 LED_PWR，配 R5 的 510 欧电阻接到 GND，插上电就亮的，归电路管而不归程序管，咱们认元件就认到这。

文本层读不出二极管的朝向，这一点咱们交代清楚来历。LED 的导通只认一个方向，而这块板的行为是拉低才亮（这一页末尾的实验槽位里您自己就能验证到），咱们把这个行为倒回去推，电流就只能从 3.3V 的那一头流向 PC13，咱们倒推出来的接法是 D1 的正极接在电源上，负极那一头咱们经 R2 落到引脚。整条通路咱们画成图：

```mermaid
flowchart LR
    A["3.3V 电源轨 VCC3V3"] --> B["LED D1（正极→负极）"]
    B --> C["R2 限流电阻 510Ω"]
    C --> D[PC13 引脚]
    D -->|"写 0：引脚接到 GND，电流有回路"| E[灯亮]
    D -->|"写 1：引脚也被拉到 3.3V，两头等电位，回路里没有电流"| F[灯灭]
```

接法的名字叫灌电流，英文的资料里写作 sink。意思是电流从外面的电源流进来，引脚给电流提供一个落到地的出口，引脚这时候是在往外排电流的。跟它相对的拉电流（source）是引脚自己从 3.3V 取电往外送的。方向的判断咱们有一个简单的办法，电流从引脚流出去的是拉，从外面流进引脚再落到地的是灌。

## 为什么写 0 才亮

图有了，写 0 才亮的事咱们顺着电路就能走通。引脚写 0 的时候输出的是低电平，PC13 内部把线接到了 GND，于是 3.3V 的电流经 D1、经 R2、经引脚落到地，回路闭合了，电流流过了发光二极管，灯就亮了。引脚写 1 的时候输出的是高电平，PC13 上也是同样的 3.3V，D1 两头的电位一样，回路里的电压差是零，电流流不动了，灯也就灭了。有一个误会咱们在这里说清，咱们写 1 的时候灯灭，原因是两头电位一样、电流没了路，咱们并没有在这时候关上哪个开关。

PC13 归的是 GPIOC 这个外设管，往它写数之前咱们得把 GPIOC 的时钟开起来，这件事[黄金模板一章](../../00-foundations/05-golden-template/04-firmware-and-main)读过的，[内存站讲时钟门控的那一页](../../03-memory/02-bus-matrix/05-clock-gating)又对着地址看过一遍，外设的时钟没开，您往寄存器里写的数是不生效的。引脚内部的上管下管长什么样、推挽输出是怎么回事，下一页[引脚里面的电路](./02-pin-inner-structure)正面画给咱们。

## R2 的 510 欧在限什么

发光二极管自己不挡电流的，两头的电压一够，流过的电流想要多大就有多大，所以咱们串一颗电阻，把电流压到安全的档位上。咱们拿欧姆定律估一估这盏灯的工作电流：电源是 3.3V 的，扣掉 LED 的正向压降和引脚输出低电平时的压降，剩下的落在 510 欧上。LED 的正向压降咱们按常见的 2V 估，引脚的压降按零点几伏估，剩下的 1V 上下除以 510 欧，电流就在 2mA 的量级上。

咱们得交代一句，压降的数字是估算的，手册里没有写它们的数据，所以这一段的数只能算量级对得上，您要精确的值得拿万用表到板上量，或者去查您手上那批 LED 的规格书。估出来的 2mA 上下，咱们拿去对了数据手册的门槛，正好在 PC13 的限制里，手册的原文下一节贴。

## PC13 是个体力有限的脚

ST 的数据手册（DS5319 Rev 20）在第 3 节的引脚定义表里给 PC13 列了一行，表里给它的脚名是 PC13-TAMPER-RTC，ST 给 F103 按闪存容量分了小、中、大容量几档，咱们这块 C8T6 属于中容量，它在 LQFP48 封装的 2 号脚，备选的功能是 TAMPER-RTC。要紧的信息在脚注里，咱们把原文贴出来：

::: details DS5319 引脚定义表脚注 5 与 6 原文（pdftotext 读出）
```output
5. PC13, PC14 and PC15 are supplied through the power switch. Since the switch only sinks a limited amount of current
   (3 mA), the use of GPIOs PC13 to PC15 in output mode is limited: the speed should not exceed 2 MHz with a maximum
   load of 30 pF and these IOs must not be used as a current source (e.g. to drive a LED).
6. Main function after the first backup domain power-up. Later on, it depends on the contents of the Backup registers even
   after reset (because these registers are not reset by the main reset). For details on how to manage these IOs, refer to the
   Battery backup domain and BKP register description sections in the STM32F10xxx reference manual, available from the
   STMicroelectronics website: www.st.com.
```
:::

脚注的原文咱们一句一句读。PC13、PC14、PC15 的供电走的是一个电源开关，开关只扛得住 3mA 的电流，所以 PC13 到 PC15 输出模式的速度不许超过 2MHz，负载电容的上限是 30pF，而且不许拿来当拉电流的电流源用，脚注里举的反例恰好就是驱动 LED 的情形。咱们把这一段和板子的接法摆在一起看，板厂绕开的正是它：手册不许引脚当往外送电流的源头，板子就把灯接在了 3.3V 的那一侧，让引脚走灌电流的路，灌的方向落在 3mA 的份额里。板载灯低电平点亮的事，根子有半截在 ST 的脚注上。

电流的正面限制还有一处，咱们看数据手册 5.3.13 节的段落，它写的是 GPIO 一般能灌能拉 8mA，放宽了电压规格能到 20mA，唯独 PC13、PC14、PC15 只能到 3mA 的水平：

::: details DS5319 第 5.3.13 节 Output driving current 原文（pdftotext 读出）
```output
The GPIOs (general-purpose inputs/outputs) can sink or source up to ±8 mA, and sink or
source up to ±20 mA (with a relaxed VOL/VOH) except PC13, PC14 and PC15, which can
sink or source up to ±3 mA. When using the GPIOs PC13 to PC15 in output mode, the
speed should not exceed 2 MHz with a maximum load of 30 pF.
```
:::

咱们上一节估的电流在 2mA 上下，落在 3mA 的份额之内，这盏灯挂在 PC13 上是安全的接法。哪天您想在 PC13 上接别的负载，手册里的门槛值得您重新量一遍。

引脚定义表的表头里每个脚都有一列类型，普通的脚那栏印 FT，表下脚注 2 写明了 FT 是 5V tolerant，意思是能容忍 5V 的输入电平。PC13 那一行的类型栏印的是短横，它没有 5V 容忍的资格，您拿 5V 的信号直接怼它是有风险的。速度的限制在黄金模板工程里也留了痕迹，`def.Speed = GPIO_SPEED_FREQ_LOW` 选的是低速档，跟 2MHz 的上限正相配，字段写进配置寄存器的哪几位，[配置寄存器与输出寄存器那一页](./03-configuration-registers)给您逐位认。

脚注 6 还说了一件事，PC13 的主功能要等备份域第一次上电才生效，之后它的行为跟着备份寄存器的内容走，而主复位不清这些寄存器。备份域是接备用电池的供电脚 VBAT 管的那一小块地界，断了主电它还活着。脚注 6 说的事咱们在这一页不往下追，因为咱们点灯用不到它，咱们要的只是 PC13 能输出高低电平，主功能什么时候生效是备份域的事，讲到备份寄存器的那一页再细看。

## 到板上把两个状态各看一遍

电脑前的活儿到上一节就做完了，剩下的现象只有板子能给，咱们把要看的实验写在下面的槽位里：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，配上调试器咱们就能动手）。
要观察什么：咱们把 PC13 配成推挽输出，然后咱们写 0 看一次、写 1 看一次，核对灯的反应。
预期现象：咱们写 0 的时候灯亮，写 1 的时候灯灭，接法是 3.3V 经 D1 和 R2 落到 PC13 的，低电平才有电流的通路。
手册依据：DS5319 Rev 20 的第 3 节引脚定义表（脚注 5），加上 5.3.13 节的输出驱动能力段落，接法出自板子自己的原理图，这块克隆板的图纸 ST 没有，板上见了才算数。
记录：待填的模板，咱们还没在开发板上验证过。
:::

咱们这一页没有引新的代码。写 0 和写 1 的具体写法，也就是置位/复位寄存器（BSRR）的位怎么摆，[黄金模板一章的 main.c 那一页](../../00-foundations/05-golden-template/04-firmware-and-main)反汇编过了，寄存器那头的细节归本章的配置寄存器与输出寄存器那一页。至于写 1 的时候 PC13 上那个 3.3V 是里面的什么东西顶上去的，这个问题咱们留给下一页正面回答。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="STM32F103x8, STM32F103xB datasheet (DS5319)"
    publisher="ST"
    chapter="3 Pinouts and pin description, Table 5 脚注 5 与 6"
    quotes="PC13, PC14 and PC15 are supplied through the power switch. Since the switch only sinks a limited amount of current (3 mA), the use of GPIOs PC13 to PC15 in output mode is limited: the speed should not exceed 2 MHz with a maximum load of 30 pF and these IOs must not be used as a current source (e.g. to drive a LED)."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="STM32F103x8, STM32F103xB datasheet (DS5319)"
    publisher="ST"
    chapter="5.3.13 I/O port characteristics, Output driving current"
    quotes="The GPIOs (general-purpose inputs/outputs) can sink or source up to ±8 mA, and sink or source up to ±20 mA (with a relaxed VOL/VOH) except PC13, PC14 and PC15, which can sink or source up to ±3 mA."
  />
  <ReferenceItem
    id="3"
    title="Blue Pill 开发板原理图（社区流传版）"
    chapter="可编程 LED：D1（LED_PC13）经 R2（510Ω）接 +3V3 与网络 PC13。电源指示灯：D2（LED_PWR）经 R5（510Ω）接 GND。元件编号以渲染图为准"
  />
</ReferenceCard>
