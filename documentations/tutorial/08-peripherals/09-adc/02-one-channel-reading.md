---
title: 读一个通道并换算成电压
description: 咱们把上一页铺垫好的采样与通道真跑起来，从手册搬出上电、校准、启动、等标志、读数据每一步的依据，在电脑上交叉编译过寄存器写法，推出换算电压的公式并真算好几组数，板上量电位器的活儿留给实验槽位。
chapter: 8
order: 2
tags:
  - blue-pill
  - adc
difficulty: intermediate
---

# 读一个通道并换算成电压

[上一页](./01-how-sampling-works)咱们把逐次逼近怎么一位一位地比、采样时间管着什么、十六个通道怎么选讲清楚了，这一页咱们就把电路真的跑起来。要答的问题有三个，咱们一个个来：一次转换怎么启动，结果从哪儿读回来，读回来的数怎么换算成电压。前两问咱们从手册原文搬依据，寄存器的写法咱们在电脑上真编译一遍，第三问咱们推出换算电压的公式，数也是交给 Python 真算出来的。板上接电位器量电压的活儿，咱们留给实验槽位。ADC 这一章写到这里就收官了，文末咱们备好了全章的自检清单，您把清单过了，这一章就算走完了。

## 动手之前，把 ADC 的钟配到合法档

咱们得从 ADC 的钟说起，因为它跟别的外设不是一个来路。RM0008 的 11.3.2 节交代的就是这口钟的来历：ADCCLK 由时钟控制器提供，它跟 PCLK2（APB2 的钟）同步，RCC 还替它配了一个专门的预分频器<RefLink id="1" preview="RM0008 Rev 21, 11.3.2 ADC clock：ADCCLK is synchronous with the PCLK2, RCC has a dedicated programmable prescaler" />。分频器装在 RCC_CFGR 的 15 到 14 位里，7.3.2 节给它的取值排了四档，编码 00 到 11 对应的分频就是 2、4、6、8<RefLink id="2" preview="RM0008 Rev 21, 7.3.2 RCC_CFGR，Bits 15:14 ADCPRE：00: PCLK2 divided by 2, 01: divided by 4, 10: divided by 6, 11: divided by 8" />。这里有个 14 MHz 的上限，您得放在心里：11 章开头写明 ADC 的输入钟由 PCLK2 分频得来，咱们不得超过它<RefLink id="3" preview="RM0008 Rev 21, 11.1 ADC introduction：The ADC input clock ... must not exceed 14 MHz" />。

复位值才是麻烦的来源，咱们把数摆出来算一遍。模板把 HCLK 配到了 64 MHz，APB2 那边是没分频的，所以 PCLK2 也是 64 MHz。RCC_CFGR 复位之后的取值里，ADCPRE 复位成的是编码 00，也就是说默认做的是除以 2，得到的 32 MHz，超了上限一倍还多。您换成除以 4 的话，得到的 16 MHz，还是超了上限。所以从 64 MHz 里给 ADC 挑分频，咱们手里只有除以 6（10.7 MHz）和除以 8（8 MHz）两个合法档位。笔者挑了除以 8，因为 8 MHz 让后面的换算时间都落在整数上，咱们记起来省事，核对起来也省了心。

::: warning
您在开 ADC 之前，记得把 RCC_CFGR 里的 ADCPRE 配好。复位默认的除以 2 档，在 64 MHz 的 PCLK2 下会把 ADC 的钟推到 32 MHz，超了手册划的 14 MHz 上限，钟不合法的时候，咱们拿到的转换结果和转换时间都没有保障。
:::

## 一次转换从头到尾

流程咱们照手册一段一段地排。头一步咱们上电，11.3.1 节写的是，咱们把 ADON 位（ADC_CR2 的第 0 位）头一次写成 1，它就把 ADC 从断电的模式里唤醒，咱们跟着等一个上电稳定时间 tSTAB，等它过去了，咱们把 ADON 再写一次，转换才真正开跑了<RefLink id="4" preview="RM0008 Rev 21, 11.3.1 ADC on-off control：set for the first time wakes up the ADC, after ADC power-up time (tSTAB) a second set starts conversion" />。第二步咱们做校准，11.4 节写的是 ADC 带着自校准的机关，校准期间它替每个电容算好各自的误差修正值，之后的每次转换都拿它来抵误差，手册还建议咱们每次上电都校一遍，校准的前提是 ADON 已经是 1，而且至少过了两个 ADC 周期。校准由 CAL 位（ADC_CR2 的第 2 位）起头，咱们把它写成 1，硬件做完校准就自己把 CAL 清掉了<RefLink id="5" preview="RM0008 Rev 21, 11.4 Calibration：recommended to perform a calibration after each power-up, CAL set by software, reset by hardware once over" />。第三步咱们把采样的通道和序列排好，这一步的寄存器，SMPR2 和 SQR1 的 L 上一页咱们认过了，SQR3 的 SQ1 这儿是头一回用，它放的是头一个转换的通道号<RefLink id="6" preview="RM0008 Rev 21, 11.12.5 ADC_SMPR2 与 11.12.9 ADC_SQR1：SMPx 选采样时间，L[3:0] 是序列长度，0000 即 1 次转换" />。第四步咱们启动单次转换，11.3.4 节写的是，CONT 位为 0 的时候就是单次模式，软件启动走 ADON 再写一次的路，转换做完了，结果存进 16 位的 ADC_DR，转换结束的标志叫 EOC（End Of Conversion），它也跟着置了起来，ADC 自己就停住了<RefLink id="7" preview="RM0008 Rev 21, 11.3.4 Single conversion mode：converted data stored in ADC_DR, EOC flag set, the ADC is then stopped" />。第五步咱们收数：EOC 装在 ADC_SR 的第 1 位，硬件在转换结束的时候置起它，咱们写 0 或者读一次 ADC_DR，都能把它顺手清掉了<RefLink id="8" preview="RM0008 Rev 21, 11.12.1 ADC_SR，Bit 1 EOC：set by hardware at the end, cleared by software or by reading the ADC_DR" />。

```mermaid
flowchart LR
    A["ADON 写 1<br/>从断电里唤醒"] --> B["等上电稳定 tSTAB"]
    B --> C["CAL 置 1<br/>等硬件清零"]
    C --> D["配 SMPR2 / SQR1 / SQR3"]
    D --> E["ADON 再写一次<br/>单次转换开跑"]
    E --> F["等 ADC_SR 的 EOC"]
    F --> G["读 ADC_DR<br/>EOC 顺手清零"]
```

## 写法落到寄存器上

上面的流程，咱们把它收成两份代码，放在 .dsh/rewrite/scratch/02-one-channel-reading/ 的底下，咱们只做交叉编译，不做链接的工作。adc1_prepare 管的是准备工作，咱们在里面开钟、配引脚、配寄存器、上电加校准。adc1_read_channel0_once 管的是收数，里面就是启动、等标志、读值的三步：

```c
/* 这份文件只编不烧录，验证正文里的寄存器写法能过编译。
 * ADC1 的基地址、ADC_TypeDef 结构体、各寄存器位都来自 CMSIS 头文件 stm32f103xb.h。 */
#include "stm32f103xb.h"

void adc1_prepare(void)
{
    /* ADC1 与 PA0 的时钟从 APB2 上开出来 */
    RCC->APB2ENR |= RCC_APB2ENR_ADC1EN | RCC_APB2ENR_IOPAEN;

    /* PCLK2 = 64 MHz，预分频取 8 分：64/8 = 8 MHz，不超 14 MHz 上限 */
    RCC->CFGR |= RCC_CFGR_ADCPRE_DIV8;

    /* PA0 = ADC12_IN0，模拟输入：MODE 与 CNF 全零 */
    GPIOA->CRL &= ~(GPIO_CRL_MODE0 | GPIO_CRL_CNF0);

    /* 通道 0 采样时间 239.5 周期：SMPR2 的 SMP0 写 111 */
    ADC1->SMPR2 |= ADC_SMPR2_SMP0_0 | ADC_SMPR2_SMP0_1 | ADC_SMPR2_SMP0_2;

    /* 规则序列长度 1：SQR1 的 L = 0000，第 1 个转换放通道 0（SQR3 写 0） */
    ADC1->SQR1 = 0;
    ADC1->SQR3 = 0;

    /* 上电，等 ADC 内部稳定 */
    ADC1->CR2 |= ADC_CR2_ADON;
    for (volatile uint32_t i = 0; i < 10000; ++i) { __NOP(); }

    /* 校准：先复位校准寄存器，等 RSTCAL 落回 0，再起 CAL，等硬件清零 */
    ADC1->CR2 |= ADC_CR2_RSTCAL;
    while (ADC1->CR2 & ADC_CR2_RSTCAL) {}
    ADC1->CR2 |= ADC_CR2_CAL;
    while (ADC1->CR2 & ADC_CR2_CAL) {}
}

uint16_t adc1_read_channel0_once(void)
{
    /* 启动一次转换：ADON 再写一次（CONT=0 就是单次模式） */
    ADC1->CR2 |= ADC_CR2_ADON;

    /* 等转换结束标志 */
    while (!(ADC1->SR & ADC_SR_EOC)) {}

    /* 读结果：读 DR 的动作由硬件顺手把 EOC 清掉 */
    return (uint16_t)ADC1->DR;
}
```

挑的引脚咱们也交代一句。PA0 在数据手册的引脚表里标着 ADC12_IN0，也就是说它是 ADC1 和 ADC2 共用的第 0 号输入通道<RefLink id="9" preview="STM32F103x8/xB datasheet 引脚定义表：PA0-WKUP 的额外功能栏写着 ADC12_IN0" />。您要把它配成模拟输入，做的动作是 CRL 里 MODE0 和 CNF0 两个 4 位字段全清零，跟 [GPIO 章配置寄存器那一页](../01-gpio-and-led/03-configuration-registers)配输入口的路数对得上，只是模拟输入的场合连上下拉也不接。代码里校准等的是 RSTCAL 和 CAL 两个位，RSTCAL（第 3 位）由咱们软件置 1，硬件在校准寄存器初始化完以后就清了它<RefLink id="10" preview="RM0008 Rev 21, 11.12.3 ADC_CR2，Bit 3 RSTCAL：set by software and cleared by hardware, cleared after the calibration registers are initialized" />，CAL 做完了校准也归硬件清零，所以咱们拿两个 while 等它们归零。

编译和反汇编的命令，咱们原样贴在下面，跑完了的退出码是 0：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-one-channel-reading
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c -DSTM32F103xB \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include \
 adc_single.c -o adc_single.o
arm-none-eabi-objdump -d adc_single.o
```

收数的那段反汇编短，咱们把它摘出来放在正文里，您对着看启动、等标志、读数三步各落在哪条指令上：

```output
000000b4 <adc1_read_channel0_once>:
  b4:	b480      	push	{r7}
  b6:	af00      	add	r7, sp, #0
  b8:	4b09      	ldr	r3, [pc, #36]	@ (e0 <adc1_read_channel0_once+0x2c>)
  ba:	689b      	ldr	r3, [r3, #8]
  bc:	4a08      	ldr	r2, [pc, #32]	@ (e0 <adc1_read_channel0_once+0x2c>)
  be:	f043 0301 	orr.w	r3, r3, #1
  c2:	6093      	str	r3, [r2, #8]
  c4:	bf00      	nop
  c6:	4b06      	ldr	r3, [pc, #24]	@ (e0 <adc1_read_channel0_once+0x2c>)
  c8:	681b      	ldr	r3, [r3, #0]
  ca:	f003 0302 	and.w	r3, r3, #2
  ce:	2b00      	cmp	r3, #0
  d0:	d0f9      	beq.n	c6 <adc1_read_channel0_once+0x12>
  d2:	4b03      	ldr	r3, [pc, #12]	@ (e0 <adc1_read_channel0_once+0x2c>)
  d4:	6cdb      	ldr	r3, [r3, #76]	@ 0x4c
  d6:	b29b      	uxth	r3, r3
  d8:	4618      	mov	r0, r3
  da:	46bd      	mov	sp, r7
  dc:	bc80      	pop	{r7}
  de:	4770      	bx	lr
  e0:	40012400 	.word	0x40012400
```

字面池里那个 0x40012400 就是 ADC1 的基地址。字面池是编译器把常量地址集中存在指令后面的一小块数据，它的来历在[异常返回与尾链那一页](../../04-exceptions/01-exception-model/04-return-and-tail-chaining)讲过，CMSIS 头文件 stm32f103xb.h 的 607 行写的正是 APB2 外设基址加 0x2400。咱们看指令落点：ba 行读的是 CR2（基址加 8），be 行往里或上了 1，也就是 ADON 再写一次的启动动作。c8 行读的是 SR（基址加 0），ca 行做的是跟 0x2 相与，正好对上第 1 位的 EOC，要是相与的结果是零，咱们就跳回去接着等。d4 行读的是基址加 0x4C，那是 ADC_DR 的地址，11.12.14 节写明它的地址偏移就是 0x4C<RefLink id="11" preview="RM0008 Rev 21, 11.12.14 ADC_DR：Address offset 0x4C，Bits 15:0 DATA[15:0] 只读，装规则通道的转换结果" />，读回来的值由 uxth 取出低 16 位，咱们把它当返回值交出去。adc1_prepare 的完整反汇编也真生成了，篇幅原因咱们把它收进折叠块：

::: details adc1_prepare 的完整反汇编
```output
00000000 <adc1_prepare>:
   0:	b480      	push	{r7}
   2:	b083      	sub	sp, #12
   4:	af00      	add	r7, sp, #0
   6:	4b28      	ldr	r3, [pc, #160]	@ (a8 <adc1_prepare+0xa8>)
   8:	699b      	ldr	r3, [r3, #24]
   a:	4a27      	ldr	r2, [pc, #156]	@ (a8 <adc1_prepare+0xa8>)
   c:	f443 7301 	orr.w	r3, r3, #516	@ 0x204
  10:	6193      	str	r3, [r2, #24]
  12:	4b25      	ldr	r3, [pc, #148]	@ (a8 <adc1_prepare+0xa8>)
  14:	685b      	ldr	r3, [r3, #4]
  16:	4a24      	ldr	r2, [pc, #144]	@ (a8 <adc1_prepare+0xa8>)
  18:	f443 4340 	orr.w	r3, r3, #49152	@ 0xc000
  1c:	6053      	str	r3, [r2, #4]
  1e:	4b23      	ldr	r3, [pc, #140]	@ (ac <adc1_prepare+0xac>)
  20:	681b      	ldr	r3, [r3, #0]
  22:	4a22      	ldr	r2, [pc, #136]	@ (ac <adc1_prepare+0xac>)
  24:	f023 030f 	bic.w	r3, r3, #15
  28:	6013      	str	r3, [r2, #0]
  2a:	4b21      	ldr	r3, [pc, #132]	@ (b0 <adc1_prepare+0xb0>)
  2c:	691b      	ldr	r3, [r3, #16]
  2e:	4a20      	ldr	r2, [pc, #128]	@ (b0 <adc1_prepare+0xb0>)
  30:	f043 0307 	orr.w	r3, r3, #7
  34:	6113      	str	r3, [r2, #16]
  36:	4b1e      	ldr	r3, [pc, #120]	@ (b0 <adc1_prepare+0xb0>)
  38:	2200      	movs	r2, #0
  3a:	62da      	str	r2, [r3, #44]	@ 0x2c
  3c:	4b1c      	ldr	r3, [pc, #112]	@ (b0 <adc1_prepare+0xb0>)
  3e:	2200      	movs	r2, #0
  40:	635a      	str	r2, [r3, #52]	@ 0x34
  42:	4b1b      	ldr	r3, [pc, #108]	@ (b0 <adc1_prepare+0xb0>)
  44:	689b      	ldr	r3, [r3, #8]
  46:	4a1a      	ldr	r2, [pc, #104]	@ (b0 <adc1_prepare+0xb0>)
  48:	f043 0301 	orr.w	r3, r3, #1
  4c:	6093      	str	r3, [r2, #8]
  4e:	2300      	movs	r3, #0
  50:	607b      	str	r3, [r7, #4]
  52:	e003      	b.n	5c <adc1_prepare+0x5c>
  54:	bf00      	nop
  56:	687b      	ldr	r3, [r7, #4]
  58:	3301      	adds	r3, #1
  5a:	607b      	str	r3, [r7, #4]
  5c:	687b      	ldr	r3, [r7, #4]
  5e:	f242 720f 	movw	r2, #9999	@ 0x270f
  62:	4293      	cmp	r3, r2
  64:	d9f6      	bls.n	54 <adc1_prepare+0x54>
  66:	4b12      	ldr	r3, [pc, #72]	@ (b0 <adc1_prepare+0xb0>)
  68:	689b      	ldr	r3, [r3, #8]
  6a:	4a11      	ldr	r2, [pc, #68]	@ (b0 <adc1_prepare+0xb0>)
  6c:	f043 0308 	orr.w	r3, r3, #8
  70:	6093      	str	r3, [r2, #8]
  72:	bf00      	nop
  74:	4b0e      	ldr	r3, [pc, #56]	@ (b0 <adc1_prepare+0xb0>)
  76:	689b      	ldr	r3, [r3, #8]
  78:	f003 0308 	and.w	r3, r3, #8
  7c:	2b00      	cmp	r3, #0
  7e:	d1f9      	bne.n	74 <adc1_prepare+0x74>
  80:	4b0b      	ldr	r3, [pc, #44]	@ (b0 <adc1_prepare+0xb0>)
  82:	689b      	ldr	r3, [r3, #8]
  84:	4a0a      	ldr	r2, [pc, #40]	@ (b0 <adc1_prepare+0xb0>)
  86:	f043 0304 	orr.w	r3, r3, #4
  8a:	6093      	str	r3, [r2, #8]
  8c:	bf00      	nop
  8e:	4b08      	ldr	r3, [pc, #32]	@ (b0 <adc1_prepare+0xb0>)
  90:	689b      	ldr	r3, [r3, #8]
  92:	f003 0304 	and.w	r3, r3, #4
  96:	2b00      	cmp	r3, #0
  98:	d1f9      	bne.n	8e <adc1_prepare+0x8e>
  9a:	bf00      	nop
  9c:	bf00      	nop
  9e:	370c      	adds	r7, #12
  a0:	46bd      	mov	sp, r7
  a2:	bc80      	pop	{r7}
  a4:	4770      	bx	lr
  a6:	bf00      	nop
  a8:	40021000 	.word	0x40021000
  ac:	40010800 	.word	0x40010800
  b0:	40012400 	.word	0x40012400
```
:::

准备函数的字面池是三个地址，咱们把每一个落点都跟您对上。0x40021000 是 RCC 外设的基地址：c 行往 APB2ENR（偏移 0x18）或上了 0x204，那正是 ADC1EN 的第 9 位加 IOPAEN 的第 2 位。18 行往 RCC_CFGR（偏移 4）或上了 0xC000，咱们把 ADCPRE 两位写成编码 11，对应的就是除以 8 那档。0x40010800 是 GPIOA 的落点，24 行清掉的是 CRL 的低 4 位。剩下那个 0x40012400 上都是 ADC1 的活儿：30 行往 SMPR2（偏移 0x10）或上了 7，咱们把 SMP0 配成 111，选的就是 239.5 周期档。3a 和 40 行往 SQR1（偏移 0x2C）与 SQR3（偏移 0x34）写的是 0，写出来就是序列长度一、通道零的排法。这段代码咱们还没在板子上跑过，烧录和观察留给下面的槽位。

## 转换要多久

转换要多久的问题，RM0008 的 11.6 节给了咱们公式：总转换时间 Tconv 等于采样时间加 12.5 个周期，采样时间就是上一页讲过的 SMPx 选的那一档，12.5 个周期是逐次逼近比完十二位再加半拍的固定开销<RefLink id="12" preview="RM0008 Rev 21, 11.6 Channel-by-channel programmable sample time：Tconv = Sampling time + 12.5 cycles" />。同一节还给了个样例，ADCCLK 在 14 MHz、采样 1.5 周期的组合下，14 个周期正好凑出 1 µs 的时长。咱们拿模板的 64 MHz 真算一遍，脚本咱们放在同一个 scratch 目录里，跑出来的是两档 ADCCLK、各档采样时间的转换时长：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-one-channel-reading
python3 adc_voltage.py
```

```output
ADCCLK = 32 MHz（复位默认，超 14 MHz 上限）
  SMP=000 采样   1.5 周期  Tconv =  14.0 周期 =     0.44 us
  SMP=011 采样  28.5 周期  Tconv =  41.0 周期 =     1.28 us
  SMP=111 采样 239.5 周期  Tconv = 252.0 周期 =     7.88 us
ADCCLK = 8 MHz（本页选的档）
  SMP=000 采样   1.5 周期  Tconv =  14.0 周期 =     1.75 us
  SMP=011 采样  28.5 周期  Tconv =  41.0 周期 =     5.12 us
  SMP=111 采样 239.5 周期  Tconv = 252.0 周期 =    31.50 us

VREF = 3.3 V，一步 = VREF/4096 = 0.8057 mV
  DATA=   0  V = DATA*3.3/4096 = 0.0000 V
  DATA=1024  V = DATA*3.3/4096 = 0.8250 V
  DATA=2048  V = DATA*3.3/4096 = 1.6500 V
  DATA=4095  V = DATA*3.3/4096 = 3.2992 V
满码 4095 对应 3.2992 V，永远差一步到 3.3 V
```

头一档咱们列出来给您做反面参照：默认的 32 MHz 看着快了三倍，可它是超了上限的非法档，快出来的数字不作数。在咱们选的 8 MHz 下，最快的 1.5 周期档一次 1.75 µs，最慢的 239.5 周期档一次 31.5 µs。您要是读电位器这类手拧出来的慢信号，拿最慢档就完全够用了，采样窗口也拉长了，源阻抗带来的偏差还小。往后您想连着采几路模拟量，总时长拿上面的表乘上路数就出来了。

## 从数到电压

数怎么变成电压，咱们从手册的两个事实推起。头一个事实在 11.5 节：规则组的转换结果不带偏移，十六位的 ADC_DR 里只有十二位是有效数字，右对齐的时候低十二位就是结果，高四位补的都是零<RefLink id="13" preview="RM0008 Rev 21, 11.5 Data alignment 与 Figure 27：For regular group channels no offset is subtracted so only twelve bits are significant，右对齐时 D11..D0 落在低 12 位" />。上一页咱们留过一句对齐的话，这儿咱们把它兑现。咱们看对齐的方向：它归 ADC_CR2 第 11 位的 ALIGN 位管，咱们写 0 它就右对齐，咱们写 1 它才左对齐。您再看 ADC_CR2 复位后的取值 0x0000 0000，ALIGN 咱们不去碰它，它就一直停在复位落下的 0 上，所以本页的代码一个字都不用写，出来的就已经是右对齐了。另一个事实是咱们选的参考电压：数据手册的供电一节写明，用 ADC 的时候 VDDA 最低要 2.4 V，而且 VDDA 必须接 VDD<RefLink id="14" preview="STM32F103x8/xB datasheet：VSSA, VDDA = 2.0 to 3.6 V，minimum voltage to be applied to VDDA is 2.4 V when the ADC is used，VDDA and VSSA must be connected to VDD and VSS" />。咱们手里的 Blue Pill 供电是 3.3 V，VDDA 是跟着 VDD 走的，所以对咱们来说参考电压就是 3.3 V。

十二位二进制能数出 4096 个不同的值，咱们从 0 数到 4095。换算的式子上一页咱们已经算过一遍了，算出来的就是读数乘 3.3 再除以 4096，这一页咱们接着把它的依据从手册里搬出来。笔者的推法是这样的：ADC 把 0 到 VREF 之间切成了 4096 步，每一步的宽度是 VREF 除以 4096，输入落在了第几步里，DATA 写下来的就是几。所以换算公式就是下面这两行：

```text
V = DATA × VREF / 4096 = DATA × 3.3 / 4096
```

上面 Python 输出的后半段就是公式真算的几组数，咱们挑着看：一步是 0.8057 mV，半量程的 2048 对应 1.6500 V。有个细节值得您掂量，满码 4095 算出来的是 3.2992 V，差了一步到 3.3 V，因为最大的编码只能标出第 4095 步的底边，永远够不着满刻度的位置。您在别人的代码里多半见过把分母写成 4095 的版本，那样满码就正好对上 3.3 V 了，可两套算法在中段的差别小，满量程附近的差别能到 0.8 mV 上下。手册里没有给出公式的标准答案，咱们按步宽推导用了 4096，误差量级您心里有数就行，精确的标定得靠实测，那正好是实验槽位的活儿。

## HAL 把这几步藏在哪

您平时用 HAL 的话，这套流程其实每天都在走，只是被包起来了。咱们照源码一句句对。咱们从启动看起。HAL_ADC_Start 住在 stm32f1xx_hal_adc.c 的 1036 行，头一步调的 ADC_Enable 住在 2232 行，它调 __HAL_ADC_ENABLE 把 ADON 置了起来，然后数一段 ADC_STAB_DELAY_US 的空循环等稳定，确认了 ADC 真正使能才放行<RefLink id="15" preview="stm32f1xx_hal_adc.c 2232 行 ADC_Enable：__HAL_ADC_ENABLE 后等 ADC_STAB_DELAY_US，确认使能" />。回到 HAL_ADC_Start 的 1122 行，软件启动的时候，它把 SWSTART 和 EXTTRIG 两位一次性或进了 CR2 里<RefLink id="16" preview="stm32f1xx_hal_adc.c 1122 行：SET_BIT(CR2, ADC_CR2_SWSTART | ADC_CR2_EXTTRIG)，软件启动走 SWSTART 位" />。也就是说 HAL 走的是 EXTSEL（选触发源的三位字段）选成 SWSTART 的软件启动路，咱们写 SWSTART 位同样能开跑，手册在 CR2 的位定义里写明了这样的通路<RefLink id="17" preview="RM0008 Rev 21, 11.12.3 ADC_CR2，Bit 22 SWSTART：starts conversion if SWSTART is selected as trigger event by EXTSEL[2:0]" />。等标志在 1193 行的 HAL_ADC_PollForConversion，单次转换的分支就是一个 while 等 SR 的 EOC，等超了它拿 HAL_GetTick 的毫秒数判断<RefLink id="18" preview="stm32f1xx_hal_adc.c 1193 行 HAL_ADC_PollForConversion：while SR 的 EOC 为 0 就接着等，超时返回 HAL_TIMEOUT" />。收数在 1762 行的 HAL_ADC_GetValue，函数体就一句 return hadc->Instance->DR 而已，注释特意写明读 DR 的时候硬件会自动清 EOC，跟咱们寄存器版的行为是一字不差的<RefLink id="19" preview="stm32f1xx_hal_adc.c 1762 行 HAL_ADC_GetValue：return hadc->Instance->DR，EOC 是由硬件在读 DR 时自动清除的" />。校准则住在 stm32f1xx_hal_adc_ex.c 的 119 行，HAL_ADCEx_Calibration_Start 把 11.4 节的手续一步一步走全了：停掉转换关掉 ADC，等够了两个 ADC 周期，置上 RSTCAL 等硬件清了它，再置上 CAL 等硬件清零了才往下走<RefLink id="20" preview="stm32f1xx_hal_adc_ex.c 119 行 HAL_ADCEx_Calibration_Start：停并关 ADC，等前置周期，RSTCAL 复位后 CAL 起校准，均等硬件清零" />。咱们在寄存器层写的每一行，HAL 里都有一句对应的代码，您两边对照着读，哪一层您都不糊涂。

轮询等标志的收数姿势，跟[轮询与更新中断](../03-timers/03-poll-or-interrupt)那页定时器的等 UIF 是同一个路数。转换一秒几十次的话，CPU 空转等 EOC 没什么负担。您要是想几十路连续采，或者采的时候还要干别的活儿，那也就该换中断或者 DMA 了。DMA 怎么接管数据搬运，[DMA 章的开头一页](../06-dma/01-second-master)讲的就是它。ADC 自己的中断位怎么接，咱们这门课就不展开了。

## 接个电位器量一量

板上验证咱们留了个现成的对象：一个电位器。咱们把它的两端分别接 3V3 和 GND，滑臂咱们接到 PA0 上，您拧滑臂，滑的就是 0 到 3.3 V 之间的电压。程序里咱们拿本页的两份代码配上串口打印，把 DATA 和换算出来的电压一起打出来，拧到头跟拧到底的时候各读一次，两头的读数都能对上 3.3 V 和 0 V 附近的话，公式就算拿到板上验证过了。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，电位器的滑臂接 PA0，两端接的是 3V3 与 GND，拿串口看读数就行了）。
要观察什么：咱们拧电位器，在滑臂拧到两头和中间的三个位置各读一次 DATA 和换算电压，咱们再换一档采样时间重读一遍。
预期现象：咱们读到的 DATA 应当随滑臂单调变化，两头的读数分别落在 0 和 4095 附近，换算电压接近万用表量到的滑臂电压，理由是 11.5 节的右对齐与咱们推的步宽公式。
手册依据：RM0008 Rev 21 的 11.3.1、11.3.4、11.4 与 11.5 节，引脚接法出自数据手册的引脚定义表。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 本章自检

ADC 这一章写到这里就收官了，咱们把下面的清单过一遍，都答得上来就算走完了。

- [ ] 逐次逼近怎么把一个电压比成十二位的数，采样时间在转换里占哪一段（[逐次逼近、采样时间与通道](./01-how-sampling-works)）
- [ ] 十六个通道怎么选进序列，SMPR、SQR 这些寄存器各管什么（[逐次逼近、采样时间与通道](./01-how-sampling-works)与本页）
- [ ] ADC 的钟从哪儿分出来，上限多少，64 MHz 的 PCLK2 有哪几档合法分频（本页）
- [ ] ADON 写几次才算启动一次转换，校准什么时候做、CAL 由谁清零（本页）
- [ ] EOC 在哪个寄存器第几位，怎么置起、怎么清掉，读 DR 的时候发生了什么（本页）
- [ ] DATA 怎么换算成电压，满码 4095 对应几伏，分母 4096 和 4095 两个版本差在哪（本页）

这一章的底细咱们交代清楚。逐次逼近的比法、采样时间与通道的寄存器分工，是从手册原文搬的。转换时间的表和电压换算的数，是咱们在电脑上真跑 Python 算的。寄存器写法是交叉编译通过的，反汇编也是真实跑出来的输出。板上的读数、电位器的两头电压、校准实际花的时间，这些都得等咱们把实验跑完回来补，咱们还没有在开发板上验证过。ADC 这一章收工了，下一站轮到了看门狗与低功耗，那边管的是程序跑飞了怎么救、芯片睡着了怎么醒。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.3.2 ADC clock"
    quotes="The ADCCLK clock provided by the Clock Controller is synchronous with the PCLK2 (APB2 clock). The RCC controller has a dedicated programmable prescaler for the ADC clock."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="7.3.2 Clock configuration register (RCC_CFGR)"
    quotes="Bits 15:14 ADCPRE: ADC prescaler. Set and cleared by software to select the frequency of the clock to the ADCs. || 00: PCLK2 divided by 2, 01: PCLK2 divided by 4, 10: PCLK2 divided by 6, 11: PCLK2 divided by 8"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.1 ADC introduction"
    quotes="The ADC input clock is generated from the PCLK2 clock divided by a prescaler and it must not exceed 14 MHz."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.3.1 ADC on-off control"
    quotes="When the ADON bit is set for the first time, it wakes up the ADC from Power Down mode. || Conversion starts when ADON bit is set for a second time by software after ADC power-up time (tSTAB)."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.4 Calibration"
    quotes="Calibration is started by setting the CAL bit in the ADC_CR2 register. Once calibration is over, the CAL bit is reset by hardware and normal conversion can be performed. || It is recommended to perform a calibration after each power-up. || Before starting a calibration, the ADC must have been in power-on state (ADON bit = '1') for at least two ADC clock cycles."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.12.5 ADC_SMPR2, 11.12.9 ADC_SQR1"
    quotes="Bits 29:0 SMPx[2:0]: Channel x Sample time selection || Bits 23:20 L[3:0]: Regular channel sequence length, 0000: 1 conversion"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.3.4 Single conversion mode"
    quotes="This mode is started either by setting the ADON bit in the ADC_CR2 register (for a regular channel only) or by external trigger, while the CONT bit is 0. || The converted data is stored in the 16-bit ADC_DR register. The EOC (End Of Conversion) flag is set. || The ADC is then stopped."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.12.1 ADC status register (ADC_SR)"
    quotes="Bit 1 EOC: End of conversion. This bit is set by hardware at the end of a group channel conversion (regular or injected). It is cleared by software or by reading the ADC_DR."
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet"
    publisher="ST"
    chapter="引脚定义表"
    quotes="PA0-WKUP 额外功能：ADC12_IN0"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.12.3 ADC control register 2 (ADC_CR2)"
    quotes="Bit 3 RSTCAL: Reset calibration. This bit is set by software and cleared by hardware. It is cleared after the calibration registers are initialized."
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.12.14 ADC regular data register (ADC_DR)"
    quotes="Address offset: 0x4C || Bits 15:0 DATA[15:0]: Regular data. These bits are read only. They contain the conversion result from the regular channels."
  />
  <ReferenceItem
    id="12"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.6 Channel-by-channel programmable sample time"
    quotes="The total conversion time is calculated as follows: Tconv = Sampling time + 12.5 cycles || With an ADCCLK = 14 MHz and a sampling time of 1.5 cycles: Tconv = 1.5 + 12.5 = 14 cycles = 1 µs"
  />
  <ReferenceItem
    id="13"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.5 Data alignment"
    quotes="For regular group channels no offset is subtracted so only twelve bits are significant."
  />
  <ReferenceItem
    id="14"
    author="STMicroelectronics"
    title="STM32F103x8/xB datasheet"
    publisher="ST"
    chapter="电源与供电方案"
    quotes="VSSA, VDDA = 2.0 to 3.6 V: external analog power supplies for ADC, reset blocks, RCs, and PLL (minimum voltage to be applied to VDDA is 2.4 V when the ADC is used). || VDDA and VSSA must be connected to VDD and VSS, respectively."
  />
  <ReferenceItem
    id="15"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL 驱动源码 stm32f1xx_hal_adc.c"
    publisher="ST"
    chapter="2232 行 ADC_Enable"
    quotes="__HAL_ADC_ENABLE(hadc) 之后按 ADC_STAB_DELAY_US 数空循环等稳定，再确认 ADC_IS_ENABLE 后返回"
  />
  <ReferenceItem
    id="16"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL 驱动源码 stm32f1xx_hal_adc.c"
    publisher="ST"
    chapter="1036 行 HAL_ADC_Start，1122 行"
    quotes="SET_BIT(hadc->Instance->CR2, (ADC_CR2_SWSTART | ADC_CR2_EXTTRIG))"
  />
  <ReferenceItem
    id="17"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="11.12.3 ADC control register 2 (ADC_CR2)"
    quotes="Bit 22 SWSTART: Start conversion of regular channels. It starts a conversion of a group of regular channels if SWSTART is selected as trigger event by the EXTSEL[2:0] bits."
  />
  <ReferenceItem
    id="18"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL 驱动源码 stm32f1xx_hal_adc.c"
    publisher="ST"
    chapter="1193 行 HAL_ADC_PollForConversion"
    quotes="while(HAL_IS_BIT_CLR(hadc->Instance->SR, ADC_FLAG_EOC))，超时置 HAL_ADC_STATE_TIMEOUT 并返回 HAL_TIMEOUT"
  />
  <ReferenceItem
    id="19"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL 驱动源码 stm32f1xx_hal_adc.c"
    publisher="ST"
    chapter="1762 行 HAL_ADC_GetValue"
    quotes="EOC flag is not cleared here by software because automatically cleared by hardware when reading register DR. || return hadc->Instance->DR"
  />
  <ReferenceItem
    id="20"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL 驱动源码 stm32f1xx_hal_adc_ex.c"
    publisher="ST"
    chapter="119 行 HAL_ADCEx_Calibration_Start"
    quotes="1. Disable ADC peripheral || 2. Calibration prerequisite delay before starting the calibration (ADC enabled for at least two ADC clock cycles) || 3. Resets ADC calibration registers (RSTCAL) || 4. Start ADC calibration (CAL)"
  />
</ReferenceCard>
