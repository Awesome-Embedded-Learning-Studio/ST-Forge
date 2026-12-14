---
title: HSI、HSE 与 LSI
description: 芯片里有哪几个能产生时钟的东西：内部 8 MHz 的 HSI、外部晶振的 HSE、32.768 kHz 的 LSE 和 40 kHz 上下的 LSI，各自多准、多快、花多少电，黄金模板用的是哪一个。
chapter: 5
order: 1
tags:
  - blue-pill
  - cortex-m3
  - clock
difficulty: intermediate
---

# HSI、HSE 与 LSI

咱们在[复位那一页](../01-from-reset-to-main/01-what-reset-sets)认过一句话，上电之后的时钟默认跑在内部 8 MHz 上，而且这件事是 RCC_CR 的复位值定的。这一页咱们接着往下问，问的是这个 8 MHz 从哪儿来、它准不准。芯片里能自己产生时钟的东西不止它一个，其余的各多准、多快，咱们挨个数给您看。最后咱们把黄金模板翻出来对一对，看看它实际用的是哪一个。节拍链条的两端您都见过了，[系统节拍那一章](../../04-exceptions/02-systick/)算过 8 MHz 和 64 MHz 之下的重装值怎么配，源头这半截就由咱们在这一页补上。

## 芯片里有四个时钟源

咱们把 RM0008 时钟控制那一章的 7.2 节翻了一遍，能自己产生时钟的东西，咱们一共数出了四个。咱们给它们分档就看两件事，一件是快慢的事，另一件是里外的事。

咱们数的头一个是 HSI，英文名 high-speed internal 说的就是高速内部时钟，它是芯片里面自带的 8 MHz RC 振荡器。RC 振荡器咱们给您白话一句，它靠的是电阻和电容的充放电，不用在外面接任何的零件，一上电就能跑起来了。

咱们数的第二个是 HSE，英文名 high-speed external 说的就是高速外部时钟，它是一颗住在芯片外面的 4 到 16 MHz 石英晶振或者陶瓷谐振器。石英晶振靠的是晶片自己的机械振动来定频率，所以它稳，可它起振是需要时间的，咱们还得在芯片外面给它配电容。咱们 Blue Pill 板上焊的那颗 8 MHz 晶振就是它。

剩下两个是低速的一对，它们给的是 RTC（real-time clock，日历时钟外设）和看门狗这类慢慢数数的东西当钟用。LSE 是外面接的一颗 32.768 kHz 晶振，英文名 low-speed external 说的就是低速外部。LSI 是芯片里的一个 RC 振荡器，英文名 low-speed internal 说的就是低速内部，频率落在了 30 到 60 kHz 之间，手册给的典型值是 40 kHz。咱们板上那颗 32.768 kHz 的小晶振就是 LSE，咱们在原理图上找它的时候，看见它接在原理图的 PC14 和 PC15 旁边，LSE 住的也就是 PC14 和 PC15 这一对脚了。

```mermaid
flowchart LR
    subgraph 芯片里面
        HSI["HSI<br/>内部 RC，8 MHz"]
        LSI["LSI<br/>内部 RC，30 到 60 kHz"]
    end
    subgraph 芯片外面
        XTAL8["8 MHz 晶振"] -->|驱动| HSE["HSE<br/>外部晶振，4 到 16 MHz"]
        XTAL32["32.768 kHz 晶振"] -->|驱动| LSE["LSE<br/>外部晶振"]
    end
    HSI -->|复位后默认| SYS["SYSCLK<br/>系统时钟"]
    HSE -.->|过 PLL 才能上来，下一页讲| SYS
```

咱们把四个源的名目数完了，能直接当系统时钟用的，咱们数来只有 HSI 和 HSE 两个，因为 LSE 和 LSI 各有各的差事，LSE 喂的是 RTC，LSI 喂的是独立看门狗和自动唤醒单元。RM0008 在 7.2.5 节写明了它的差事，LSI 在低功耗的 Stop 和 Standby 模式下照常供钟，喂的就是这两样<RefLink id="4" preview="RM0008, 7.2.5 LSI clock：IWDG 与 AWU 的时钟源，Stop 和 Standby 模式下可继续运行" />。

## HSI：开机就有的那一个

咱们在复位那一页把 RCC_CR 的复位值逐位念过，HSION 和 HSIRDY 上的值上电就是 1，也就是说 HSI 上了电就开着、已经就绪了。换别的振荡器咱们就得等，唯独它上电就绪了，所以复位后系统时钟的默认来路是它。RM0008 在 7.2.6 节写明了，复位之后系统时钟选的就是 HSI，原话咱们搬给您看：`After a system reset, the HSI oscillator is selected as system clock`。

它的速度咱们一个数就说完了，8 MHz 是它的全部家底。它的准头，咱们把数据手册电气特性里 Table 24 的精度档抄给您。ST 出厂的时候拿 25 °C 校准过每一颗芯片，承诺的是 25 °C 下偏差在负 1.1% 到正 1.8% 之间，温度一拉开的时候，档位就跟着松了<RefLink id="8" preview="DS5319 Rev 20, Table 24：HSI 振荡器特性，ACCHSI 各温度档与 tsu(HSI)" />。启动时间倒是极快，1 到 2 微秒就绪了，功耗也就 80 微安上下的样子，咱们换来的便宜是它不用等任何外面的电路。

光念数字还是干巴巴的，咱们就拿 python3 把精度换算成了微秒，问的是拿 HSI 数一秒钟最坏差多少，算式一行就写完了，频率偏差乘上一秒就出来了：

```bash
cd .dsh/rewrite/scratch/01-clock-sources
python3 accuracy_calc.py
```

```output
HSI = 8 MHz，拿它数一秒钟，各温度档最坏会差多少微秒：
  TA = 25 °C（出厂校准）: 偏慢 11000 µs，偏快 18000 µs
  TA = 0 到 70 °C: 偏慢 13000 µs，偏快 20000 µs
  TA = -10 到 85 °C: 偏慢 15000 µs，偏快 22000 µs
  TA = -40 到 105 °C: 偏慢 20000 µs，偏快 25000 µs
  用户微调后最坏 1%（RM0008 7.3.1 HSITRIM 条款）：一秒差 10000 µs

LSI 典型 40 kHz，散布 30 到 60 kHz（Table 25）：
  按 40 kHz 算一秒：偏慢 250000 µs，偏快 500000 µs

HSE 对照：DS5319 没给晶振精度数（晶振厂商定）。拿常见 ±20 ppm 算一秒：
  20 ppm = 20/1000000，一秒差 20.0 µs
```

咱们算过的 25 °C 档一秒最坏差出 18 毫秒，这个差法拿它对时是什么都对不上的，可它喂 CPU 跑指令、数外设的节拍，1% 量级的偏差在大多数活里无伤大雅。想拧准一点的话也有办法，RCC_CR 里给咱们留了五根微调位 HSITRIM，出厂的时候默认 16，RM0008 的原话说这个默认值加上出厂校准值之后，应当把 HSI 修到 8 MHz 的正负百分之一以内。原话里 40 kHz 那个数说的是 HSICAL 相邻两档之间的步进，HSITRIM 加减的正是这个校准值，所以咱们每拧一格，量出来的频率挪动就是 40 kHz 上下的样子<RefLink id="5" preview="RM0008, 7.3.1：HSITRIM 条款，默认值 16 修到 8 MHz ± 1%" />。咱们模板里给 HAL 传的校准值就是默认档，代码里的写法是 `RCC_HSICALIBRATION_DEFAULT`，等下看代码的时候您能对上。

## HSE：外面那颗 8 MHz 晶振

咱们把板子翻过来看看（咱们不用真翻板子，翻一页原理图就完事了），8 MHz 的晶振接在 OSC_IN 和 OSC_OUT 两个脚上。咱们从 Blue Pill 原理图的 PDF 里用 pdftotext（把 PDF 抽成纯文本的命令行小工具）把这块抠出来对过数，晶振的编号是 Y2，两边各挂一只 20 pF 的负载电容，封装是 0603（一种指甲盖一半大的贴片尺寸代号），咱们记作 C13 和 C14，还有一只 1 MΩ 的电阻 R6 并在晶振两端。这三样都不是随手放的，咱们一件件给您讲。

C13 和 C14 的名目是负载电容，咱们给您讲一句它的道理。石英晶振标的是 8 MHz，可它实际振出来的频率是跟着电路走的，厂家给晶振标了一个负载电容额定值，电路配出来的电容对上了，晶振才振在标称的 8 MHz 上。数据手册 5.3.6 节给的配法是，CL1 和 CL2 串起来的结果再加杂散电容，要等于晶振要求的负载值，杂散电容咱们一般按 2 到 7 pF 估，引脚和走线的电容也算在内<RefLink id="8" preview="DS5319 Rev 20, 5.3.6：CL = CL1 × CL2 / (CL1 + CL2) + Cstray" />。起振的条件咱们还没说完，放大电路的增益得够、电路的负阻得大于晶振的等效电阻，讲这类条件的应用笔记是 ST 专门写的。AN2834 咱们手里有，它讲的是 ADC 精度，布局上它提了一句晶振要靠近芯片、周围铺地的事<RefLink id="9" preview="AN2834 Rev 10, 4.2.14：晶振靠近 MCU 摆放，周围铺地" />。完整的算法在它的姊妹篇 AN2867 里，那本咱们仓库里没有存，所以这里的交代咱们只到条件存在为止。R6 那颗 1 MΩ 电阻是外接的反馈电阻，它并联在晶振的两头，它干的活是把放大电路偏置在线性区里好起振。芯片内部自己也带了一只反馈电阻，数据手册 Table 22 列的 RF 典型值是 200 kΩ，板上在内部电阻之外再并一只 1 MΩ 是能见到的配法。板上为什么要并这一颗的问题，原理图和手册都没写它的缘故，咱们就不替它编理由了。

HSE 的准头，咱们得说数据手册不给数，因为精度是晶振厂家定的事，同一颗芯片换了晶振就换了个精度。RM0008 在 7.2.1 节给了评语，咱们搬给您，4 到 16 MHz 的外部振荡器，能让主时钟的频率非常准<RefLink id="1" preview="RM0008, 7.2.1 HSE clock：4 到 16 MHz 外部振荡器，频率非常准" />。量级上咱们拿常见晶振的 ±20 ppm 当参照，数一秒差的是 20 微秒，跟 HSI 的 18000 微秒差着三个数量级。它慢的地方是启动，数据手册 Table 22 给的典型启动时间 2 毫秒，而且是实测会随晶振厂家明显变化的量。HAL 给它留的耐心是 100 毫秒，咱们把头文件里的原行 grep 出来给您看：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh path Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
grep -n "HSE_STARTUP_TIMEOUT\|LSE_STARTUP_TIMEOUT" project/0_template/firmware/stm32f1xx_hal_conf.h
```

```output
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
88:#define HSE_STARTUP_TIMEOUT 100U /*!< Time out for HSE start up, in ms */
119:#if !defined(LSE_STARTUP_TIMEOUT)
120:#define LSE_STARTUP_TIMEOUT 5000U /*!< Time out for LSE start up, in ms */
```

咱们搭 HSE 的时候要等启动、零件也要外配，换来的准值不值，得看您的活是什么。这里还有一层保险值得交代给您，RM0008 的 7.2.7 节有一个时钟安全系统，英文的缩写是 CSS（clock security system），它的差事是晶振罢工时由硬件自动接手。咱们打开它之后，硬件就替咱们盯着 HSE，一旦它停了，硬件就把 HSE 关掉了、给系统时钟换回 HSI，再发一个 NMI（不可屏蔽中断的意思）给软件报信<RefLink id="6" preview="RM0008, 7.2.7 CSS：HSE 失效时自动切回 HSI 并发 NMI" />。HSI 在这里当的是备胎，RM0008 在 7.2.2 节末尾也写了同样的话。

## LSI 与 LSE：低速的一对

LSI 是芯片里的另一个 RC 振荡器，频率落在了 30 到 60 kHz 之间，手册给的典型值是 40 kHz。看门狗要的就是这么一个脾气，主时钟全停了它也得数着数，Stop 和 Standby 的低功耗模式下它照跑。代价是它的散布大，咱们上面算过，拿它数一秒最坏差了半秒，所以看门狗的超时时间咱们从来只当量级看。启动倒是快，85 微秒就封了顶，功耗在 1 微安上下的样子。

LSE 是外面的那颗 32.768 kHz 晶振，咱们板上有，它接的脚是 PC14 和 PC15。它的精度 RC 给不了，因为晶振的精度归厂家管，RM0008 7.2.4 节的评语是低功耗而且相当准，专门喂的是 RTC 做日历<RefLink id="3" preview="RM0008, 7.2.4 LSE clock：低功耗高精度，供 RTC" />。它最大的脾气是启动慢，数据手册 Table 23 给的典型启动时间，25 °C 的室温下要 2.5 秒，冷到负 40 度的时候能到 60 秒。HAL 给它的耐心是 5 秒超时，就是您刚在输出里看到的 `LSE_STARTUP_TIMEOUT 5000U`。咱们课程的活里 RTC 还没上场，这一对您见过差事就行。

## 模板用的是哪一个

答案咱们直接亮出来，黄金模板用的是 HSI，板上那颗晶振在模板里是闲着的。咱们把模板配置时钟的代码贴出来看：

```c
void SystemClock_Config(void) {
  RCC_OscInitTypeDef osc = {0};
  osc.OscillatorType = RCC_OSCILLATORTYPE_HSI;
  osc.HSIState = RCC_HSI_ON;
  osc.HSICalibrationValue = RCC_HSICALIBRATION_DEFAULT;
  osc.PLL.PLLState = RCC_PLL_ON;
  osc.PLL.PLLSource = RCC_PLLSOURCE_HSI_DIV2; /* 4MHz  */
  osc.PLL.PLLMUL = RCC_PLL_MUL16;             /* 64MHz */
  HAL_RCC_OscConfig(&osc);
```

`RCC_OSCILLATORTYPE_HSI` 一行就把话说明白了，振荡器选的是 HSI，HSE 是压根没开的。路径咱们给您捋一遍，HSI 的 8 MHz 除以 2 变 4 MHz，再交给了 PLL 去倍频，乘上 16 倍出了 64 MHz，最后交到系统时钟的手上。倍频器怎么干活是下一页的正题，模板的全速节拍来自内部那个不太准的 RC，板上那颗准得多的 8 MHz 晶振是闲着的。头文件里的常量咱们也 grep 对过了，真实的输出您看下面这一段，HAL 拿这些数当换算延时的底数：

```bash
cd /home/charliechen/ST-forge
grep -n "HSI_VALUE\|HSE_VALUE\|LSI_VALUE\|LSE_VALUE" project/0_template/firmware/stm32f1xx_hal_conf.h
```

```output
79:#if !defined(HSE_VALUE)
81:#define HSE_VALUE 25000000U /*!< Value of the External oscillator in Hz */
83:#define HSE_VALUE 8000000U /*!< Value of the External oscillator in Hz */
85:#endif /* HSE_VALUE */
97:#if !defined(HSI_VALUE)
98:#define HSI_VALUE 8000000U /*!< Value of the Internal oscillator in Hz */
99:#endif                     /* HSI_VALUE */
104:#if !defined(LSI_VALUE)
105:#define LSI_VALUE 40000U /*!< LSI Typical Value in Hz */
106:#endif /* LSI_VALUE */   /*!< Value of the Internal Low Speed oscillator in Hz \
114:#if !defined(LSE_VALUE)
115:#define LSE_VALUE                                                              \
117:#endif   /* LSE_VALUE */
```

行 115 的定义末尾带着一个续行反斜杠，32768 这个数落在它的续行上，grep 是按行匹配的，它带不回来续行上的内容，所以您在输出里看不见这一行，数值本身咱们直接看文件：LSE 记的是 32768 Hz。

::: warning
HSE 在模板里是没开的，可 `HSE_VALUE` 写的 8 MHz 是按“板上焊了 8 MHz 晶振”认的。哪天您改代码走 HSE 路线，这个数得跟板上实际焊的晶振对上。要是您换了别的频率的晶振又忘了改它，HAL 算出来的波特率、延时会整体偏一个倍数，症状就是串口乱码了、延时也不准了。
:::

## 板上把时钟量出来

纸上的四个源、四组数，咱们在板上能把其中几个亲手量出来。芯片有一个叫 MCO 的功能，它的全名是 microcontroller clock output，翻译过来是时钟输出引脚的意思，RM0008 的 7.2.10 节写明它能把四个信号里的一个送出去，可选的是 SYSCLK、HSI、HSE、PLL 除以 2，由 RCC_CFGR 的 MCO 位选。落到的具体引脚是 PA8，这件事是咱们从数据手册的引脚定义表里查到的，PA8 的复用功能里就有 MCO<RefLink id="7" preview="RM0008, 7.2.10 Clock-out capability：MCO 可输出 SYSCLK、HSI、HSE、PLL/2" /><RefLink id="8" preview="DS5319 Rev 20, 引脚定义表：PA8 的复用功能含 MCO" />。咱们把 HSI 送出来，示波器或频率计的探针夹上去，8 MHz 的节拍就从芯片里走到您眼前了。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，示波器的探针夹 PA8 就能量）。
要观察什么：咱们把 MCO 配成输出 HSI，拿频率计量 PA8 上的时钟频率，再顺带把 HSE 的档位也量一遍，看看晶振档给的是不是 8 MHz。
预期现象：HSI 档咱们应读到接近 8 MHz、偏差在 1% 到 2% 量级的数，温度变了这个数会挪，理由是数据手册 Table 24 的精度档。HSE 档咱们应读到接近 8 MHz 的更稳的数。
手册依据：RM0008 的 7.2.10 节写明 MCO 能输出 HSI 和 HSE，DS5319 的 Table 24 给了 HSI 的精度档。
记录：待填的模板，咱们还没在开发板上验证过，咱们还没把示波器接上来做验证。
:::

时钟源咱们认完了，四个里谁准谁快、模板实际用的谁，您现在都能答了。下一页咱们接着看模板那两行代码的后半截，看 PLL 怎么把 4 MHz 的输入倍到 64 MHz、系统时钟怎么切到 PLL 的输出，咱们到[PLL 倍频与系统时钟切换](./02-pll-and-sysclk)那一页接着走。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.1 HSE clock"
    quotes="The 4 to 16 MHz external oscillator has the advantage of producing a very accurate rate on the main clock."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.4 LSE clock"
    quotes="The LSE crystal is a 32.768 kHz Low Speed External crystal or ceramic resonator. It has the advantage providing a low-power but highly accurate clock source to the real-time clock peripheral (RTC)"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.5 LSI clock"
    quotes="The LSI RC acts as an low-power clock source that can be kept running in Stop and Standby mode for the independent watchdog (IWDG) and Auto-wakeup unit (AWU). The clock frequency is around 40 kHz (between 30 kHz and 60 kHz)."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.1 Clock control register (RCC_CR)"
    quotes="Reset value: 0x0000 XX83 where X is undefined. || The default value is 16, which, when added to the HSICAL value, should trim the HSI to 8 MHz ± 1%. The trimming step (Fhsitrim) is around 40 kHz between two consecutive HSICAL steps. || Set by hardware to indicate that internal 8 MHz RC oscillator is stable."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.7 Clock security system (CSS)"
    quotes="If a failure is detected on the HSE clock, the HSE oscillator is automatically disabled, a clock failure event is sent to the break input of the advanced-control timers (TIM1 and TIM8) and an interrupt is generated || a detected failure causes a switch of the system clock to the HSI oscillator and the disabling of the HSE oscillator."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.10 Clock-out capability"
    quotes="One of 4 clock signals can be selected as the MCO clock: SYSCLK, HSI, HSE, PLL clock divided by 2."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet (DS5319)"
    publisher="ST"
    year="2023"
    chapter="5.3.6 与 5.3.7 电气特性，Table 22 到 25"
    quotes="CL = CL1 x CL2 / (CL1 + CL2) + Cstray || Table 24: ACCHSI –1.1 to 1.8 % (TA = 25 °C), tsu(HSI) 1 to 2 µs || Table 22: tSU(HSE) typ 2 ms || Table 25: fLSI 30 to 60 kHz typ 40 kHz || Table 23: tSU(LSE) typ 2.5 s up to 60 s"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="AN2834: How to optimize the ADC accuracy in the STM32 MCUs"
    publisher="ST"
    year="2024"
    chapter="4.2.14 Component placement and routing"
    quotes="Quartz crystals must be surrounded by ground tracks/plane. || Additionally, place the crystal close to the microcontroller."
  />
</ReferenceCard>
