---
title: 定时器名单与内部结构
description: 咱们数出这颗芯片里的定时器名单，拿数据手册和 CMSIS 头文件对清它们的差别，再翻开 RM0008 的时基单元认全通用定时器内部的部件。
chapter: 8
order: 1
tags:
  - blue-pill
  - timer
difficulty: intermediate
---

# 定时器名单与内部结构

[时钟站](../../05-boot-and-clock/)算总线的那一页给咱们留过一笔：APB1 上的外设钟是 32 MHz，可挂在那里的定时器被硬件翻回了 64 MHz，翻倍的条文咱们照手册讲过了，动机那半句咱们标明了是推测。定时器的钟既然送到了门口，咱们这一章就推门进去把它讲清楚。这一页答的是三个问题：您手里的这颗芯片装了哪几个定时器，它们各自的差别在哪，通用定时器里面住了哪些部件。答案咱们都拿手册原文和头文件来作数，数完了名单，后面三页再拿这套部件去干算周期、开中断、做 PWM 的活儿。

## 手里的芯片有哪几个定时器

咱们翻 STM32F103x8/xB 的数据手册，它的 2.3.15 节按类数了这颗芯片里的计时部件。咱们数出来的计时部件是下面这些，翻的版本是 DS5319 的 Rev 20<RefLink id="1" preview="DS5319 Rev 20, 2.3.15 Timers and watchdogs：an advanced-control timer, three general-purpose timers, two watchdog timers and a SysTick timer" />。咱们把它翻成名单给您：

- 高级控制定时器一颗，就是头一行点过名的 TIM1
- 通用定时器三颗，住的是 TIM2、TIM3、TIM4
- 看门狗两只，独立看门狗 IWDG 和窗口看门狗 WWDG 各管各的一摊
- 内核自带的 SysTick 一个，是异常与中断站里的老熟人了

咱们把手里的 Blue Pill 拿来对了对，板子的丝印写的是 STM32F103C8T6，型号对上了，上面数出来的名单就是它身上的全部了。

SysTick 咱们不算生，[异常与中断站](../../04-exceptions/02-systick/)已经拿它配过一毫秒的节拍了，它住的地方是内核，不走的是 APB 总线，咱们数名单时把它认出来就行。两只看门狗各管各的一摊，IWDG 用的是一只独立的 40 kHz 内部 RC 振荡器供钟，WWDG 用的是主时钟供钟，它们都是往下数的倒计时器，数到了 0 就复位芯片，本站就不展开它们了。

要看两者的差别在哪，数据手册的表 4 给了最省事的一张对比，咱们把它照原文翻成中文给您看：

| 定时器 | 计数位宽 | 计数方向 | 预分频系数 | DMA 请求 | 捕获/比较通道 | 互补输出 |
| --- | --- | --- | --- | --- | --- | --- |
| TIM1 | 16 位 | 向上、向下、先上后下 | 1 到 65536 的任意整数 | 有 | 4 | 有 |
| TIM2、TIM3、TIM4 | 16 位 | 向上、向下、先上后下 | 1 到 65536 的任意整数 | 有 | 4 | 无 |

表里两个定时器类别只差了互补输出这一栏，这一栏里 TIM2 到 TIM4 填的都是无，填着有的只有 TIM1<RefLink id="2" preview="DS5319 Rev 20, Table 4 Timer feature comparison：16-bit，up/down，prescaler 1 到 65536，4 通道，TIM1 有互补输出而 TIM2 到 TIM4 没有" />。互补输出是给电机控制用的：两路相位相反的 PWM 中间还要插入一段死区，防的就是上下桥臂直通短路的事故。TIM1 的数据手册描述里写明了它像三相 PWM 复用在六个通道上，带的是死区和紧急关断输入，而 TIM2 到 TIM4 没有这一套，别的本事跟 TIM1 一样齐全<RefLink id="3" preview="DS5319 Rev 20, Description 一节：TIM1 三相 PWM 六通道、可编程死区，通用定时器 12 路捕获/比较/PWM，支持编码器与霍尔信号" />。咱们在这一章做的延时、节拍、PWM，四个定时器谁都干得了，以后咱们真要接电机控制的活儿，才需要咱们把 TIM1 请出来。

## 名单在头文件和存储器映射里对一遍

手册给的名单，咱们拿到电脑上再数一遍才算数：咱们让探针脚本把 CMSIS 器件头文件的真实路径报出来：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh path Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

然后咱们在这个头文件里把定时器的基地址一条条 grep 出来：

```bash
grep -n "TIM2_BASE\|TIM3_BASE\|TIM4_BASE\|TIM5_BASE" \
  third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
586:#define TIM2_BASE             (APB1PERIPH_BASE + 0x00000000UL)
587:#define TIM3_BASE             (APB1PERIPH_BASE + 0x00000400UL)
588:#define TIM4_BASE             (APB1PERIPH_BASE + 0x00000800UL)
```

这里有一处值得咱们停一下。RM0008（ST 给 F103 全家族写的参考手册）的第 15 章标题写的是“TIM2 到 TIM5 通用定时器”，可咱们在头文件里找不到 TIM5_BASE 这一行。原因出在芯片的选型上：F103 是一个家族，RM0008 把整个家族的寄存器都写全了，TIM5 只装在更大封装的型号里。数据手册管咱们这一颗，它数出来的是 TIM1 加 TIM2 到 TIM4。章标题是按家族写的，这是咱们往后翻手册时要记着的口径，落到咱们 C8T6 这颗芯片上，TIM5 和后面的 TIM6、TIM7 都不在场。

三个基地址也能跟手册对上。RM0008 第 2 章的表 3 是全芯片的寄存器边界地址表，APB1 那一段里 TIM2 占的窗是 0x4000 0000 到 0x4000 03FF，TIM3 的窗从 0x4000 0400 起，TIM4 的窗从 0x4000 0800 起，每个定时器一块 0x400 也就是 1 KB 的地址窗<RefLink id="4" preview="RM0008 Rev 21, Table 3 Register boundary addresses：0x4000 0000-0x4000 03FF TIM2、0x4000 0400-0x4000 07FF TIM3、0x4000 0800-0x4000 0BFF TIM4" />。头文件里的写法是拿 APB1PERIPH_BASE 加偏移，PERIPH_BASE 定在了 0x40000000，加出来的落点跟表 3 逐一吻合，这正是[内存系统站](../../03-memory/01-memory-map/02-f103-on-the-map)讲过的那幅 4 GB 地图上外设区的一段。TIM1 的落点在另一条桥上，它归的是 APB2，基地址是 0x4001 2C00<RefLink id="5" preview="RM0008 Rev 21, Table 3 Register boundary addresses：0x4001 2C00-0x4001 2FFF TIM1 timer" />，所以 TIM1 的使能位住在 RCC 的 APB2ENR 里，TIM2 到 TIM4 的使能位则住在 APB1ENR 的第 0 到 2 位上，位名排下来是咱们要认的 TIM2EN、TIM3EN、TIM4EN<RefLink id="6" preview="RM0008 Rev 21, 7.3.6 RCC_APB1ENR：Bit 0 TIM2EN、Bit 1 TIM3EN、Bit 2 TIM4EN" />。咱们要用哪个定时器，哪一位钟就归咱们开，外设不开钟就是死的，这一步的走法时钟站[外设时钟开关那一页](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)已经带着您走过一遍了。

::: warning
RM0008 是 F103 全家族的参考手册，章标题和位表常常是按最大的型号写的。咱们手里这颗 C8T6 没有的外设，手册里的章节照样在场。判断一颗芯片有什么，您拿它的数据手册来对，别拿参考手册的目录对。
:::

AN4013 是 ST 的一篇定时器综述，它按功能给全系列的定时器列了七类，咱们常打交道的是其中的三类。通用定时器做的是输出比较、输入捕获、传感器接口这类活儿。高级定时器是在通用能力之外加了死区插入和紧急关断的电机控制特化款。基础定时器则连输入输出的通道都没有，专职当的是时间基准<RefLink id="7" preview="AN4013 Rev 15, Overview 一节：general-purpose 定时器做输出比较、输入捕获、传感器接口；advanced 在通用能力之外加了死区插入与紧急关断；basic 没有输入输出通道，专职当时间基准" />。咱们芯片上的四颗对号入座，TIM1 是高级的，TIM2 到 TIM4 是通用的，基础定时器这一类在咱们 C8T6 上没有。它面向的是整个系列，表格里 32 位计数器之类的条款讲的是别家型号，落到 F103 上还是以 DS5319 的表 4 为准。

## 时基单元：计数器、预分频器、自动重装寄存器

名单数完了，咱们把通用定时器的盖子掀开，看看里面住了哪些部件。RM0008 的 15.3.1 节管这套部件叫时基单元（time-base unit，定时器里管计时的那一小组寄存器），三件咱们挨个念：计数器寄存器 TIMx_CNT 是数数的，预分频器寄存器 TIMx_PSC 是分频的，自动重装寄存器 TIMx_ARR 是装终点数的<RefLink id="8" preview="RM0008 Rev 21, 15.3.1 Time-base unit：Counter register (TIMx_CNT)、Prescaler register (TIMx_PSC)、Auto-Reload register (TIMx_ARR)" />。定时器数的是时间，数的活儿全靠咱们念过的三件套轮转。

供钟的路是这样的：时钟站算出的 64 MHz 定时器钟（手册里叫 TIMxCLK）从 RCC 送进来，头一站过的就是预分频器。预分频器是个 16 位的分频器，咱们写进 TIMx_PSC 的值是 N，出来的钟就是输入钟除以 N 加 1，手册写了它能把计数钟按 1 到 65536 里的任意整数分频<RefLink id="9" preview="RM0008 Rev 21, 15.2：16-bit programmable prescaler used to divide the counter clock frequency by any factor between 1 and 65536" />。分完之后的钟叫 CK_CNT，计数器 TIMx_CNT 就在这个钟的每一拍上加一或者减一。计数器数到了自动重装寄存器 TIMx_ARR 装的那个数，就算走完了一个周期，手册把这一下叫的是溢出，溢出的同时产生一个更新事件，缩写写的是 UEV。手册垫了一个条件：TIMx_CR1 里的 UDIS 位得是 0，咱们才能收到这个更新事件。UDIS 管的是更新事件禁不禁发，咱们在复位之后读到的它就是 0，所以这一章碰不到它关着的时候。下一页咱们拿 UEV 算周期，事件来了程序该怎么接、轮询还是开中断，再下一页咱们接着讲。

```mermaid
flowchart LR
    A["TIMxCLK<br/>来自 RCC，64 MHz"] --> B["预分频器<br/>TIMx_PSC，1 到 65536 分频"]
    B -->|"CK_CNT"| C["计数器<br/>TIMx_CNT，16 位"]
    D["自动重装寄存器<br/>TIMx_ARR"] -->|"比较"| C
    C -->|"计数到达 ARR，溢出"| E["更新事件 UEV"]
```

三件套里藏了两处缓冲机关，咱们得给您讲清楚。头一处是自动重装寄存器的预装。RM0008 写明了 ARR 是带预装的：您写 TIMx_ARR，写进去的是一个预装寄存器，它后面的影子寄存器才是真正拿去跟计数器比较的那个。预装值什么时候搬进影子，由 TIMx_CR1 里的 ARPE 位定。咱们把 ARPE 写成 0，预装值一写进去就生效了。咱们把 ARPE 写成 1 的话，预装值这回就得等下一个更新事件才一起搬过去了<RefLink id="10" preview="RM0008 Rev 21, 15.3.1：auto-reload register is preloaded，transfer at each update event depending on ARPE bit in TIMx_CR1" />。为什么要多这一层，咱们拿个场景说：周期正在跑的时候您改了 ARR，要是立刻就生效了，计数器这一趟的终点就半路变了，您算好的这周期长就不是您要的长了。而等下一个周期边界一起换的话，前后两个周期都是完整的。第二处在预分频器的缓冲上，机关是同一种：咱们写进 TIMx_PSC 的值也进了缓冲，新的分频系数从下一个更新事件起才生效，手册管这个叫的是可以在运转当中改<RefLink id="11" preview="RM0008 Rev 21, 15.3.1 Prescaler description：buffered，the new prescaler ratio is taken into account at the next update event" />。

CMSIS 把一整个定时器的寄存器包成了 TIM_TypeDef 结构体，时基三件套的偏移是 CNT 在 0x24、PSC 在 0x28、ARR 在 0x2C，往后排的是四个捕获/比较寄存器 CCR1 到 CCR4。咱们照头文件摘了一份结构体，拿电脑上的 gcc 编了个小程序把偏移印了出来，源码和编译命令放在了 .dsh/rewrite/scratch/01-timer-family/ 底下：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/01-timer-family
gcc -Wall -Wextra -o tim_offsets tim_offsets.c && ./tim_offsets
```

```output
sizeof(TIM_TypeDef) = 84
offsetof(CNT) = 0x24
offsetof(PSC) = 0x28
offsetof(ARR) = 0x2C
offsetof(CCR1) = 0x34
```

每个寄存器占的是 4 字节，程序印出来的偏移跟头文件注释里标的地址偏移一一对上了。咱们要读 TIM2 的计数器，就是拿 TIM2_BASE 的 0x40000000 加上 CNT 的 0x24，落点就落在了 0x40000024。RM0008 还给了咱们一条方便的许诺：计数器、自动重装寄存器和预分频寄存器在计数器运转当中也能由软件读写<RefLink id="12" preview="RM0008 Rev 21, 15.3.1：The counter, the auto-reload register and the prescaler register can be written or read by software，even when the counter is running" />，所以下面的实验咱们随时能做。

时基单元只是定时器的一半身子。时基单元之外的四个捕获/比较通道（TIMx_CCR1 到 CCR4 加它们各自的模式寄存器）是另一半，量脉宽、出 PWM 的活儿都从那里走，末页的 PWM 扩展题留给本站收尾，前面几页咱们只动时基这一半。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们把 TIM2 的钟开了、计数器使能之后，隔一小段时间连读两次 0x40000024 处的 TIM2_CNT。
预期现象：咱们读回来的两个数应该一个比一个大，差值跟间隔时间乘 CK_CNT 的频率对得上，理由是 15.3.1 节写明了计数器由 CK_CNT 驱动、运转当中可读。
手册依据：RM0008 Rev 21 的 15.3.1 节，外加 7.3.6 节 APB1ENR 的 TIM2EN 位。
记录：待填的模板，咱们还没在开发板上验证过。
:::

到这里名单和部件都齐了。下一页咱们拿这套部件干正事：把 PSC 和 ARR 配上数，算出您想要的周期，再顺着更新事件的路径去[预分频、重装与更新事件](./02-prescale-and-reload)那一页把算式一步一步走通。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319)"
    chapter="2.3.15 Timers and watchdogs"
    quotes="The medium-density STM32F103xx performance line devices include an advanced-control timer, three general-purpose timers, two watchdog timers and a SysTick timer."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319)"
    chapter="Table 4 Timer feature comparison"
    quotes="TIM1 16-bit, up/down, prescaler any integer between 1 and 65536, 4 channels, complementary outputs Yes || TIM2, TIM3, TIM4 16-bit, up/down, prescaler any integer between 1 and 65536, 4 channels, complementary outputs No"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319)"
    chapter="Description"
    quotes="The advanced-control timer (TIM1) can be seen as a three-phase PWM multiplexed on 6 channels. It has complementary PWM outputs with programmable inserted dead-times."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="Table 3 Register boundary addresses"
    quotes="0x4000 0000 - 0x4000 03FF TIM2 timer || 0x4000 0400 - 0x4000 07FF TIM3 timer || 0x4000 0800 - 0x4000 0BFF TIM4 timer"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="Table 3 Register boundary addresses"
    quotes="0x4001 2C00 - 0x4001 2FFF TIM1 timer"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="7.3.6 RCC_APB1ENR"
    quotes="Bit 0 TIM2EN: TIM2 timer clock enable || Bit 1 TIM3EN: TIM3 timer clock enable || Bit 2 TIM4EN: TIM4 timer clock enable"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="AN4013: STM32 cross-series timer overview"
    chapter="Overview"
    quotes="General-purpose timers are used with any application for: output comparison (timing and delay generation), one-pulse mode, input capture (for external signal frequency measurement), sensor interface (encoder, hall sensor) || Advanced timers: these timers have the most features. In addition to general purpose functions, they include several features related to motor control and digital power conversion applications || Basic timers are used either as timebase timers or for triggering the DAC peripheral. These timers do not have any input or output capabilities."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.3.1 Time-base unit"
    quotes="The time-base unit includes: Counter register (TIMx_CNT), Prescaler register (TIMx_PSC), Auto-Reload register (TIMx_ARR)"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.2 TIMx main features"
    quotes="16-bit programmable prescaler used to divide (also on the fly) the counter clock frequency by any factor between 1 and 65536"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.3.1 Time-base unit"
    quotes="The auto-reload register is preloaded. The content of the preload register are transferred into the shadow register permanently or at each update event (UEV), depending on the auto-reload preload enable bit (ARPE) in TIMx_CR1 register."
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.3.1 Prescaler description"
    quotes="It is based on a 16-bit counter controlled through a 16-bit register (in the TIMx_PSC register). It can be changed on the fly as this control register is buffered. The new prescaler ratio is taken into account at the next update event."
  />
  <ReferenceItem
    id="12"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.3.1 Time-base unit"
    quotes="The counter, the auto-reload register and the prescaler register can be written or read by software. This is true even when the counter is running."
  />
</ReferenceCard>
