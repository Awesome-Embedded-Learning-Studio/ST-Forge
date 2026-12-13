---
title: 逐次逼近、采样时间与通道
description: 模拟电压怎样一步步变成一个 12 位的读数，采样时间给信号源留多少充电的工夫，通道和引脚又怎样对应。
chapter: 8
order: 1
tags:
  - blue-pill
  - adc
difficulty: beginner
---

# 逐次逼近、采样时间与通道

ADC 这一章是选读的，排在咱们必读的五章（GPIO 到 I2C 那些章）后面，您把前面几站读完就已经够用了，您想跳过它直接往后读也可以，咱们回头真用上 ADC 再回来补一补，时间上也是来得及的。这一页咱们回答三个问题：一个电压怎样一步步变成 12 位的读数，采样时间为什么会影响咱们的读数，通道和引脚又怎么对上号的。机制讲清了之后，咱们在电脑上真算一遍，把咱们的读数换算成伏特数，板上才能看到的现象留给实验槽位。

有两个前面留下的口子，这一页正好就接上了。[GPIO 一章讲引脚内部结构那页](../01-gpio-and-led/02-pin-inner-structure)咱们说过，引脚配成模拟模式的时候，施密特触发器就整个断电了，咱们读输入数据寄存器永远是 0，引脚上的电压原样送进片内外设，送进的就是这一页的主角。ADC 是 analog-to-digital converter（模数转换器）的缩写，它把引脚上连续变化的电压变成一个数，芯片拿到了数才能做判断。[时钟一章讲预分频那页](../../05-boot-and-clock/02-clock-tree/03-buses-and-prescalers)咱们还给 ADC 的预分频器认过脸，当时说到了外设站再动它，这一页咱们就把它动起来。

## 电压变成数，靠的是逐次逼近

RM0008（ST 的 STM32F101xx 到 STM32F107xx 参考手册，咱们手里是 Rev 21）在 11.1 节给 ADC 定了性：它是一只 12 位的逐次逼近式模数转换器（successive approximation analog-to-digital converter），最多接 18 路复用的通道，外面的 16 路、片内的 2 路，结果存进一个 16 位的数据寄存器，咱们用的时候可以左对齐，也可以右对齐的<RefLink id="1" preview="RM0008 Rev 21, 11.1：The 12-bit ADC is a successive approximation analog-to-digital converter" />。

逐次逼近四个字说的是它定数的办法。咱们把 12 位读数想成一把从 0 到 4095 的刻度尺，转换开始后它从最高位起一位一位地试：某一位试成 1 之后，拿试出来的电压跟引脚上的输入比，比输入小咱们就留下，比输入大的话就退回 0，然后咱们接着试下一位。12 位就有 12 次这样的比较，比完剩下的刻度就是咱们的读数。数据手册（咱们手里的是 DS5319 Rev 20，ST 给 STM32F103x8/xB 出的）Table 47 的脚注里，给总转换时间列出的式子正是“采样时间 tS 加上逐次逼近的 12.5 个周期”<RefLink id="2" preview="DS5319 Rev 20, Table 47 脚注：tS for sampling +12.5 for successive approximation" />。这 12.5 个周期的来历，就是 12 次比较外加的半拍收尾。

这 12 次比较怎么走，咱们在电脑上用 python3 模拟了一遍，脚本放在了 `.dsh/rewrite/scratch/01-how-sampling-works/sar_walk.py` 里。它演示的是逐位试探的方法本身，芯片里比较器和电容阵列具体怎么搭的，手册没给咱们展开，咱们不替它编。输入取了半满量程的 1.65 V，咱们跑出来是这样：

```bash
python3 .dsh/rewrite/scratch/01-how-sampling-works/sar_walk.py
```

```output
输入 1.65 V：
  第 1次 试 2048=1.650V 留
  第 2次 试 3072=2.475V 退
  第 3次 试 2560=2.062V 退
  第 4次 试 2304=1.856V 退
  第 5次 试 2176=1.753V 退
  第 6次 试 2112=1.702V 退
  第 7次 试 2080=1.676V 退
  第 8次 试 2064=1.663V 退
  第 9次 试 2056=1.656V 退
  第10次 试 2052=1.653V 退
  第11次 试 2050=1.652V 退
  第12次 试 2049=1.651V 退
读数=2048 (1.6500 V)，共 12 次比较
```

您看它的走法：头一次比较就把范围砍掉了一半，之后咱们每走一步就砍一半，12 次比较就能从 4096 个刻度里定出咱们要的唯一读数，快就快在每一位只要问一次就定下来了。

## 时钟从哪儿来

逐次逼近是照着时钟一拍一拍比的，所以 ADC 得有自己的时钟。RM0008 的 11.3.2 节写明了来路：ADCCLK 与 PCLK2（APB2 的时钟）同步，由 RCC 里一个专门的预分频器从 PCLK2 分出来<RefLink id="3" preview="RM0008 Rev 21, 11.3.2：ADCCLK 与 PCLK2 同步，RCC 有专用的预分频器" />。手册给的选项咱们摆出来：RCC 时钟配置寄存器里的 ADCPRE 两位，给的是 PCLK2 除以 2、4、6、8 的四档<RefLink id="4" preview="RM0008 Rev 21, 7.4.11 RCC_CFGR：ADCPRE 位 00 为 PCLK2/2，01 为 /4，10 为 /6，11 为 /8" />。

上限也在这几节里定着：RM0008 的 11.1 节写明 ADC 的输入时钟不得超过 14 MHz，数据手册 Table 47 给 fADC 的最大值正是 14 MHz<RefLink id="5" preview="DS5319 Rev 20, Table 47：fADC 最大 14 MHz" />。咱们把这套分频落到您这块板子上算一算：模板固件走的是时钟一章的 HSI 路线，咱们把 4 MHz 乘上 16 倍得到 SYSCLK 64 MHz，而 APB2 这边没再分频，所以 PCLK2 也是 64 MHz。除以 2 咱们得 32 MHz，除以 4 的话得 16 MHz，两档都超了 14 MHz 的上限，所以四档里合法的只有除以 6 的约 10.7 MHz 和除以 8 的 8 MHz。下一页的例子挑的是除以 8 这一档，因为 8 MHz 算出来的时间都落在整数上，咱们记起来省事，核对的时候也省心。这也是您以后配 ADC 的时候最容易超限的地方：复位默认的除以 2 档，在这块板上就是不合法的。

```mermaid
flowchart LR
    PCLK2["PCLK2（64 MHz）"] --> PRE["ADCPRE 预分频<br/>÷2 / ÷4 / ÷6 / ÷8"]
    PRE -->|"合法档：÷6 得 10.7 MHz<br/>÷8 得 8 MHz（≤14 MHz）"| ADC["ADC1"]
    IN0["PA0=IN0 … PA7=IN7<br/>PB0=IN8 PB1=IN9<br/>PC0=IN10 … PC5=IN15"] --> MUX["模拟多路开关<br/>一次只选一路"]
    SEN["片内：温度传感器=IN16<br/>VREFINT=IN17"] --> MUX
    MUX -->|"采样时间 tS"| SH["采样电容充上电"] --> SAR["逐次逼近<br/>12.5 周期 12 次比较"] --> DR["ADC_DR<br/>16 位数据寄存器"]
```

图里通道和多路开关画在了时钟前面，是因为采样和比较的每一步都照着 ADCCLK 走，时间都是拿它来计量的。咱们下一节就算时间怎么算。

## 采样时间：给电容留够充电的工夫

逐次逼近比的是电容上存的电压，所以正式比之前，ADC 得把内部的采样电容接到引脚上充一阵电，充多久就是咱们说的采样时间。数据手册 Table 47 给出了充电路上的两个内部量：采样开关的电阻 RADC 最大 1 kΩ，内部的采样保持电容 CADC 最大 8 pF<RefLink id="6" preview="DS5319 Rev 20, Table 47：RADC 最大 1 kΩ，CADC 最大 8 pF" />。您外接的信号源也有自己的内阻 RAIN，它跟 RADC 串在一起给 8 pF 的电容充电，内阻越大电容就充得越慢了，采样结束的时候电容还没充到位，咱们读到的数就偏低了。

源的内阻低到多少才算够，数据手册拿一张表给了数。Table 48 列的是各档采样时间下允许的最大外部阻抗，误差是按四分之一 LSB 来算的<RefLink id="7" preview="DS5319 Rev 20, Table 48：1.5 周期对应 RAIN 最大 0.4 kΩ，7.5 周期 5.9 kΩ，13.5 周期 11.4 kΩ，28.5 周期 25.2 kΩ，41.5 周期 37.2 kΩ，55.5 周期 50 kΩ" />。咱们看两头：最短的 1.5 周期只许 0.4 kΩ，这样的源基本是直接焊在引脚上的，最长的一档 55.5 周期也才放到 50 kΩ 的水平。表里的数就是采样时间影响读数的实底：同样的信号源，咱们把采样时间配短了，电容就充不满了，读数也就不可靠了。

每一路通道的采样时间还能单独配。RM0008 的 11.6 节写明，采样时间由 ADC_SMPR1 和 ADC_SMPR2 里的 SMPx 位逐通道选择，手册给了咱们八档可选，短的一档 1.5 个周期、长的一档 239.5 个 ADCCLK 周期<RefLink id="8" preview="RM0008 Rev 21, 11.12.4 与 11.12.5：SMPx[2:0] 的 000 是 1.5 周期，001 是 7.5，010 是 13.5，011 是 28.5，100 是 41.5，101 是 55.5，110 是 71.5，111 是 239.5" />。HAL 把这八档做成了八个宏，咱们在头文件里核了一遍：

```bash
grep -n "ADC_SAMPLETIME_1CYCLE_5\|ADC_SAMPLETIME_7CYCLES_5\|ADC_SAMPLETIME_239CYCLES_5" third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Inc/stm32f1xx_hal_adc.h
```

```output
314:#define ADC_SAMPLETIME_1CYCLE_5                   0x00000000U                                              /*!< Sampling time 1.5 ADC clock cycle */
315:#define ADC_SAMPLETIME_7CYCLES_5      ((uint32_t)(                                      ADC_SMPR2_SMP0_0)) /*!< Sampling time 7.5 ADC clock cycles */
321:#define ADC_SAMPLETIME_239CYCLES_5    ((uint32_t)(ADC_SMPR2_SMP0_2 | ADC_SMPR2_SMP0_1 | ADC_SMPR2_SMP0_0)) /*!< Sampling time 239.5 ADC clock cycles */
```

::: warning
电位器、光敏电阻分压这类内阻几十 kΩ 的源，您配了最短的 1.5 周期就会读偏，原因就在 Table 48 给的线上：1.5 周期只许 0.4 kΩ 的源内阻。拿不准的时候咱们选长的一档，代价只是转换慢了一点。
:::

## 一档采样要多少时间

RM0008 的 11.6 节给了总时间的算式：Tconv 等于采样时间加 12.5 个周期<RefLink id="9" preview="RM0008 Rev 21, 11.6：Tconv = Sampling time + 12.5 cycles" />。它举的例子是 ADCCLK 14 MHz 配 1.5 周期的采样，用手册例子里的 1.5 加 12.5，咱们得 14 个周期，折下来的时间正好 1 µs。咱们把这八档在两种时钟下各算了一遍，脚本咱们放在 `.dsh/rewrite/scratch/01-how-sampling-works/adc_math.py`，14 MHz 是手册的例子，8 MHz 是您这块板子实际跑的那一档：

```bash
python3 .dsh/rewrite/scratch/01-how-sampling-works/adc_math.py
```

```output
量化台阶总数  = 4096
1 LSB         = 0.8057 mV
读数    0 -> 0.0000 V
读数 1024 -> 0.8250 V
读数 2048 -> 1.6500 V
读数 4095 -> 3.2992 V

fADC = 14 MHz
  采样   1.5 周期 + 12.5 =  14.0 周期 ->   1.00 us
  采样   7.5 周期 + 12.5 =  20.0 周期 ->   1.43 us
  采样  13.5 周期 + 12.5 =  26.0 周期 ->   1.86 us
  采样  28.5 周期 + 12.5 =  41.0 周期 ->   2.93 us
  采样  41.5 周期 + 12.5 =  54.0 周期 ->   3.86 us
  采样  55.5 周期 + 12.5 =  68.0 周期 ->   4.86 us
  采样  71.5 周期 + 12.5 =  84.0 周期 ->   6.00 us
  采样 239.5 周期 + 12.5 = 252.0 周期 ->  18.00 us

fADC = 8 MHz
  采样   1.5 周期 + 12.5 =  14.0 周期 ->   1.75 us
  采样   7.5 周期 + 12.5 =  20.0 周期 ->   2.50 us
  采样  13.5 周期 + 12.5 =  26.0 周期 ->   3.25 us
  采样  28.5 周期 + 12.5 =  41.0 周期 ->   5.12 us
  采样  41.5 周期 + 12.5 =  54.0 周期 ->   6.75 us
  采样  55.5 周期 + 12.5 =  68.0 周期 ->   8.50 us
  采样  71.5 周期 + 12.5 =  84.0 周期 ->  10.50 us
  采样 239.5 周期 + 12.5 = 252.0 周期 ->  31.50 us
```

咱们对一遍数：14 MHz 那一栏里，1.5 周期的档正好 1 µs，239.5 周期的档正好 18 µs，都跟手册对上了。1 µs 是 RM0008 11.6 节的例子，18 µs 是数据手册 Table 47 的总转换时间上限<RefLink id="10" preview="DS5319 Rev 20, Table 47：tCONV 最大 18 µs（fADC = 14 MHz），14 到 252 个周期" />。8 MHz 那一栏是同一个式子算到您的板子上，咱们算出最快 1.75 µs，最慢的要 31.5 µs。开机也有时间的代价：Table 47 给的上电稳定时间 tSTAB 最大 1 µs，所以您打开 ADC 之后别急着读，咱们稍等它一下。

## 通道和引脚怎么对应

咱们把这场轮换理一理：ADC 在一个时刻里能比的只有一个电压，18 路的信号里该咱们要的那一路上场，挑它的是输入端的一个模拟多路开关，RM0008 的框图把它画在了输入和转换器的中间<RefLink id="11" preview="RM0008 Rev 21, 图 22：Analog MUX 在输入通道与模数转换器之间" />。

选中哪一路是通道号决定的，通道和引脚的对应是布线时定好的，咱们在数据手册的引脚定义表里查得到：PA0 到 PA7 对应的是 IN0 到 IN7，PB0 和 PB1 对应的是 IN8 和 IN9，PC0 到 PC5 对应的是 IN10 到 IN15<RefLink id="12" preview="DS5319 Rev 20, 引脚定义表：PA0 ADC12_IN0，PA1 ADC12_IN1，以此到 PC5 ADC12_IN15" />。

片内还有两路不在引脚上：温度传感器接的是 IN16，内部的基准电压 VREFINT 接的是 IN17。RM0008 的 11.3.3 节还加了一条注明，而注明里说的正是这两路只在主 ADC（ADC1）上可用<RefLink id="13" preview="RM0008 Rev 21, 11.3.3：温度传感器接 ADCx_IN16，VREFINT 接 IN17，仅 ADC1 有效" />。手册只说了这一句，没讲 ADC2 上这两路接的是什么，您在 ADC2 上选这两路读不到东西。

C8T6 上有两只这样的 ADC，咱们拿 CMSIS 器件头文件核过：ADC1 和 ADC2 两个实例都定义在里头了，寄存器组的基地址是 APB2 外设区加 0x2400：

```bash
sed -n '607p;669,670p' third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
#define ADC1_BASE             (APB2PERIPH_BASE + 0x00002400UL)
#define ADC1                ((ADC_TypeDef *)ADC1_BASE)
#define ADC2                ((ADC_TypeDef *)ADC2_BASE)
```

多路开关选中的通道排不排队，RM0008 的 11.3.3 节也给了安排，16 路通道可以编进两个组：规则组（regular group）排的转换最多 16 次，次序是写在 ADC_SQRx 寄存器里的，总共几次写在 ADC_SQR1 的 L 位段里。注入组（injected group）排的最多是 4 次，登记的地方是 ADC_JSQR<RefLink id="14" preview="RM0008 Rev 21, 11.3.3：规则组最多 16 次转换，注入组最多 4 次" />。咱们日常读一路传感器，走的就是规则组。这一页咱们把多路开关和两个组的名字立起来就够了，怎么配、怎么读数，下一页[读一个通道并换算成电压](./02-one-channel-reading)咱们手把手走一遍。

参考电压的事咱们也在这儿交代掉。转换的基准是 VREF+ 和 VREF- 这一对引脚，Table 47 注明了 LQFP 这类封装里 VREF+ 在内部直接接到 VDDA（芯片模拟部分的电源引脚），VREF- 接的是 VSSA（模拟部分的地）<RefLink id="15" preview="DS5319 Rev 20, Table 47 注 3：LQFP 封装中 VREF+ 内部接 VDDA" />，您这块 C8T6 正是 LQFP48 封装。输入电压的范围就夹在基准之间，手册 11.2 节写的是 VREF- ≤ VIN ≤ VREF+。板上 VDDA 接的是 3.3 V，所以咱们的量程就是 0 到 3.3 V，这也是下一页换算的时候咱们要用的数。

咱们把转换在板上跑起来、把读数从数据寄存器里拿回来，这个要真板才看得到了，咱们留一个槽位在这儿：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器把寄存器的读数读回来就行）。
要观察什么：咱们给 PA0 加一个已知的电压（比如拿 3.3 V 和地之间的分压），把 ADC1 配成单次的转换跑起来，然后咱们读 ADC_DR 里的读数。
预期现象：咱们预期读数落在已知电压折算的码值附近，按本页 0.806 mV 一档的刻度来估，误差容几个 LSB 也是预期内的，依据是数据手册 Table 49 的总未调整误差典型 ±1.3、最大 ±2 LSB。
手册依据：RM0008 Rev 21 的 11.3.4 节单次转换模式，加数据手册 DS5319 Rev 20 的 Table 49。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 把读数换算成伏特

转换的出口是那个 16 位数据寄存器，12 位的读数放在里头，咱们把它换算成电压就是一道小学除法。咱们按最常用的直线换算式来算：电压等于读数乘以基准再除以 4096。换算的公式手册没有给，这个直线式是咱们选定来用的，您得知道它带着固有的量化误差，因为 4096 个刻度分的是 3.3 V，相邻的两档之间差 0.806 mV，比半个这一档还细的变化，咱们在读数上是分不出来的。

上面那次跑的输出里，开头几行是几个整数刻度的结果，您留意其中最后一行，读数到了顶的 4095，换出来的就是 3.2992 V，到不了 3.3 V。因为直线换算式把 3.3 V 分给了 4096 个刻度，最高的那个刻度只表示到 3.3 V 往下的第一档，满轨电压本身落在了刻度之外，这个差是算法自带的，咱们的读数没有错。

ADC 也不是无限准的，数据手册 Table 49 在标称条件下给的总未调整误差，误差的典型值是 ±1.3 LSB，最大值也不过 ±2 LSB<RefLink id="16" preview="DS5319 Rev 20, Table 49：总未调整误差典型 ±1.3 LSB，最大 ±2 LSB（fPCLK2 = 56 MHz，fADC = 14 MHz，RAIN 小于 10 kΩ）" />，所以您算出来的伏特数，末两位的小数别太当真。至于读数在寄存器里怎么对齐、怎么取出来，那是下一页的活。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="ST"
    title="RM0008: STM32F10x reference manual, Rev 21"
    publisher="ST"
    year="2025"
    chapter="11.1 ADC introduction"
    quotes="The 12-bit ADC is a successive approximation analog-to-digital converter || The result of the ADC is stored in a left-aligned or right-aligned 16-bit data register"
  />
  <ReferenceItem
    id="2"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="Table 47 脚注"
    quotes="14 to 252 (tS for sampling +12.5 for successive approximation)"
  />
  <ReferenceItem
    id="3"
    author="ST"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2025"
    chapter="11.3.2 ADC clock"
    quotes="The ADCCLK clock provided by the Clock Controller is synchronous with the PCLK2 (APB2 clock) || The RCC controller has a dedicated programmable prescaler for the ADC clock"
  />
  <ReferenceItem
    id="4"
    author="ST"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2025"
    chapter="7.4.11 RCC clock configuration register (RCC_CFGR)"
    quotes="Bits 15:14 ADCPRE: 00: PCLK2 divided by 2, 01: PCLK2 divided by 4, 10: PCLK2 divided by 6, 11: PCLK2 divided by 8"
  />
  <ReferenceItem
    id="5"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="Table 47 ADC characteristics"
    quotes="fADC ADC clock frequency: max 14 MHz"
  />
  <ReferenceItem
    id="6"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="Table 47 ADC characteristics"
    quotes="RADC: max 1 kΩ || CADC Internal sample and hold capacitor: max 8 pF"
  />
  <ReferenceItem
    id="7"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="Table 48 RAIN max for fADC = 14 MHz"
    quotes="1.5 cycles: 0.4 kΩ || 13.5 cycles: 11.4 kΩ || 55.5 cycles: 50 kΩ"
  />
  <ReferenceItem
    id="8"
    author="ST"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2025"
    chapter="11.6 与 11.12.4、11.12.5"
    quotes="SMPx[2:0]: 000: 1.5 cycles …… 111: 239.5 cycles（八档）"
  />
  <ReferenceItem
    id="9"
    author="ST"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2025"
    chapter="11.6 Channel-by-channel programmable sample time"
    quotes="Tconv = Sampling time + 12.5 cycles || With an ADCCLK = 14 MHz and a sampling time of 1.5 cycles: 14 cycles = 1 µs"
  />
  <ReferenceItem
    id="10"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="Table 47"
    quotes="tCONV: max 18 µs at fADC = 14 MHz || tSTAB Power-up time: max 1 µs"
  />
  <ReferenceItem
    id="11"
    author="ST"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2025"
    chapter="图 22 Single ADC block diagram"
    quotes="Analog MUX 位于 ADCx_IN 输入与 Analog to digital converter 之间"
  />
  <ReferenceItem
    id="12"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="引脚定义表"
    quotes="PA0 ADC12_IN0，PA1 ADC12_IN1，……，PC4 ADC12_IN14，PC5 ADC12_IN15（PA0–PA7、PB0/PB1、PC0–PC5 各引脚与通道一一对应）"
  />
  <ReferenceItem
    id="13"
    author="ST"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2025"
    chapter="11.3.3 内部通道注明"
    quotes="The temperature sensor is connected to channel ADCx_IN16 and the internal reference voltage VREFINT is connected to ADCx_IN17 || only available on the master ADC1 peripheral"
  />
  <ReferenceItem
    id="14"
    author="ST"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2025"
    chapter="11.3.3 Channel selection"
    quotes="The regular group is composed of up to 16 conversions || The injected group is composed of up to 4 conversions"
  />
  <ReferenceItem
    id="15"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="Table 47 注 3"
    quotes="In devices delivered in VFQFPN and LQFP packages, VREF+ is internally connected to VDDA"
  />
  <ReferenceItem
    id="16"
    author="ST"
    title="STM32F103x8/xB datasheet (DS5319), Rev 20"
    publisher="ST"
    year="2025"
    chapter="Table 49 ADC accuracy"
    quotes="ET Total unadjusted error: typ ±1.3, max ±2 LSB（fADC = 14 MHz）"
  />
</ReferenceCard>
