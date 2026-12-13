---
title: 扩展：PWM 与输入捕获
description: 定时器第四页：咱们拿时基驱动捕获/比较通道，答怎样输出占空比可调的方波、怎样量外部脉冲的宽度，并把模板那一章留的 PWM 对照对一遍。
chapter: 8
order: 4
tags:
  - blue-pill
  - timer
difficulty: advanced
---

# 扩展：PWM 与输入捕获

咱们给您交个底：这一页是本章的扩展页，前面的主线到[上一页](./03-poll-or-interrupt)已经走完了，入门的读者跳过这一页并不碍事。这页咱们答两个问题：怎样输出占空比可调的方波，又怎样量一个外部脉冲的宽度。用的部件是[名单那页](./01-timer-family)认过的另一半身子（四个捕获/比较通道），前几页咱们只动了时基，这一页把它们的门推开了。

这一页还有一句旧话等着咱们接上。[黄金模板的烧录与验收那页](../../00-foundations/05-golden-template/07-flash-and-verify)留过话，说模板的呼吸是软件延时版的方波，真正的呼吸得用 PWM 调出来的占空比，说好了定时器这一章要拿 PWM 版回来对照的。[内存系统那一章](../../03-memory/01-memory-map/05-gdb-poke-led)的 GDB 快照也拍过这盏灯一秒一翻的节奏。今天咱们就把 PWM 版的数算出来，跟旧版的节拍放在一张表里对一遍。AN4013 的功能表给通用定时器排的班是输出比较加输入捕获，输出比较产生的是时延，脉宽是咱们拿 PWM 的占空比调出来的，捕获那半边管的是量外部信号，咱们这一页每样各占一样<RefLink id="1" preview="AN4013 Rev 15, Overview 一节：general-purpose timers 用于 output comparison 与 input capture" />。

## PWM 的占空比从哪来

咱们把名字立住：PWM（pulse width modulation），翻成中文说的就是脉冲宽度调制，指的是频率固定、高电平占的宽度可调的方波。RM0008 的 15.3.9 节开门见山，说 PWM 模式产生的信号，频率由 TIMx_ARR 定了，占空比由 TIMx_CCRx 说了算的<RefLink id="2" preview="RM0008 Rev 21, 15.3.9 PWM mode：frequency by TIMx_ARR，duty cycle by TIMx_CCRx" />。前两页配周期用的还是同一套，PSC、ARR、CK_CNT 咱们一个都没换，新添的只有一个比较器：通道拿 CCRx 跟计数器比，CNT 数到 CCRx 的那一拍，输出就翻面了。

翻面的方向由模式定。向上计数配 PWM 模式 1 的时候，OCxREF（通道内部的参考波形）在 CNT 小于 CCRx 的期间是高，其余的时间都是低的<RefLink id="2" preview="RM0008 Rev 21, 15.3.9，Upcounting：OCxREF is high as long as TIMx_CNT is smaller than TIMx_CCRx" />。模式写进 CCMR1（捕获/比较模式寄存器）的 OC1M 位，OC1M 定的是通道输出的模式，写 110 得的是 PWM 模式 1，写 111 是互补的模式 2<RefLink id="2" preview="RM0008 Rev 21, 15.4.7 TIMx_CCMR1，OC1M=110: PWM mode 1" />。图 130 给的算例是 ARR 等于 8、CCR 等于 4，OCxREF 走的是高四拍、低五拍，咱们把这道算例搬进程序核了一遍，算出来的占空比是 0.4444，边角也算给您，CCR 比 ARR 大的时候恒高，CCR 等于 0 的时候恒低<RefLink id="2" preview="RM0008 Rev 21, 15.3.9，Upcounting：CCRx 大于 ARR 时恒高、CCRx=0 时恒低" />。

一个周期的总拍数是 ARR 加一，高电平占的拍数是 CCR，所以占空比就是 CCR 除以 ARR 加一。您想占空比细，就把 ARR 往大了配，想让占空比的改动平滑些，就在运转当中慢慢地改 CCR。CCRx 本身也带着预装的机关，OC1PE 位一置了 1，您写的新比较值就等下一个更新事件才进影子寄存器，改占空比就不会把正在输出的那一波拦腰改掉<RefLink id="2" preview="RM0008 Rev 21, 15.4.7，OC1PE=1: CCR1 preload value is loaded at each update event" />。预装寄存器等的也是更新事件，所以您开计数器之前得敲一次 UG，把各寄存器的初值都过一遍，这一步咱们上一页练过了<RefLink id="2" preview="RM0008 Rev 21, 15.3.9：initialize all the registers by setting the UG bit" />。

## 把节拍那张表对一遍

数咱们在电脑上真算。载波挑的是 1000 Hz，人眼看不出闪的。CK_CNT 还是拿 PSC 调成好算的整频，来路就是 RM0008 的 7.2 节 APB 翻倍的条文<RefLink id="3" preview="RM0008 Rev 21, 7.2：APB prescaler 非 1 时定时器钟翻倍" />：PSC 您写 63，分的就是 64，咱们到手的 CK_CNT 是 1 MHz，ARR 您再写上 999，载波就落在 1000 Hz 上了，占空比的一格是千分之一。源码我放在 .dsh/rewrite/scratch/04-pwm-and-capture/ 底下了：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/04-pwm-and-capture
python3 pwm_math.py
```

```output
CK_CNT = 1000000 Hz（TIMxCLK 64000000 Hz 除以 PSC+1 = 64）
PWM 频率 = CK_CNT / (ARR+1) = 1000000 / 1000 = 1000 Hz
Figure 130 核对: ARR=8, CCR=4 时高电平 4 拍 / 共 9 拍, 占空比 = 0.4444
调节步数 = 1000 档，每档占空比 = 0.10%
占空比   0%: CCR1 =    0, 实际占空比 = 0.000, 高电平时间 = 0 us
占空比  25%: CCR1 =  250, 实际占空比 = 0.250, 高电平时间 = 250 us
占空比  50%: CCR1 =  500, 实际占空比 = 0.500, 高电平时间 = 500 us
占空比 100%: CCR1 = 1000, 实际占空比 = 1.000, 高电平时间 = 1000 us
捕获量程: 65536 us = 65.536 ms（16 位计数器在 1 MHz CK_CNT 下一圈）
```

对着输出的这些数，咱们把旧话摆出来对。软件版的数来自[黄金模板验收那页](../../00-foundations/05-golden-template/07-flash-and-verify)，说的是灯头一秒灭着、之后每过 1000 毫秒才翻转了一次的路数，[内存系统那章](../../03-memory/01-memory-map/05-gdb-poke-led)的 GDB 快照也是拿这个节奏对的数。PWM 版换成占空比的口径之后，两版每一段的数就都齐了：

| 口径 | 软件延时版 | PWM 版 |
| --- | --- | --- |
| 翻转的最小单位 | HAL_Delay 数满 1000 次 SysTick | 载波的一拍，1 微秒 |
| 一个完整循环 | 2000 毫秒，亮灭各一半 | 您来定，占空比 0 到 100% 连续走 |
| 灯的档位 | 只有两档，全亮或者全灭 | 1000 档，中间亮度停得住 |
| 渐亮渐灭 | 做不到，亮灭之间是硬切 | CCR1 从 0 爬到 1000 就是一轮呼吸 |
| 同为 50% 的观感 | 亮一秒灭一秒，您看见的是闪 | 每秒一千次半毫秒的窄脉冲，您看见的是半亮 |

表里最后一行值得咱们停一下。两版的占空比都是 50%，可软件版的方波慢到一秒一翻，您看见的就是闪。PWM 版的载波快到一秒一千个窄脉冲，人眼把一个载波周期里的平均功率看成了亮度，您看见的就是半亮。真呼吸要的就是 CCR1 慢慢爬坡，咱们让它从 0 爬到 1000、再爬回来，一轮走的就是两千档，爬多快由您改 CCR1 的节奏定。

## 寄存器上怎么配

算好的数怎么落到寄存器上，咱们照[预分频、重装与更新事件那页](./02-prescale-and-reload)的五步添三样。引脚的那头添两样，TIM2_CH1 在不重映射的时候落在 PA0 上，这是 AFIO 重映射寄存器里 TIM2_REMAP 写 00 的接线，AFIO 管的就是引脚接到哪个外设的那组开关<RefLink id="4" preview="RM0008 Rev 21, 9.4.2 AFIO_MAPR，TIM2_REMAP=00: No remap (CH1/ETR/PA0...)" />，所以 GPIOA 的 CRL 里 PA0 的四位要配成复用功能推挽，CNF 写 10、MODE 写 11 的搭配<RefLink id="4" preview="RM0008 Rev 21, 9.2.1 GPIOx_CRL：10: Alternate function output Push-pull" />。通道这头添的一样是 CCER（捕获/比较使能寄存器）里的 CC1E，它一置了 1，OC1 才真的送到引脚上，输出的极性由 CC1P 定，咱们要高电平点亮就让它保持 0<RefLink id="5" preview="RM0008 Rev 21, 15.4.9 TIMx_CCER：CC1E=1 时 OC1 送到引脚，CC1P=0: OC1 active high" />。代码放在同一个 scratch 目录的底下：

```c
/* 这份文件只编不烧录，验证本页 PWM 的寄存器写法能过编译。
 * 基地址与位定义来自 CMSIS 头文件 stm32f103xb.h。 */
#include "stm32f103xb.h"

void tim2_pwm_setup(uint16_t ccr1)
{
    RCC->APB2ENR |= RCC_APB2ENR_IOPAEN; /* 开 GPIOA 的钟 */
    RCC->APB1ENR |= RCC_APB1ENR_TIM2EN; /* 开 TIM2 的钟 */
    GPIOA->CRL = (GPIOA->CRL & ~0xFu) | 0xBu; /* PA0 复用推挽 50 MHz：TIM2_CH1 不重映射时落在 PA0 */
    TIM2->PSC   = 63;    /* 64 分频：64 MHz / 64 = 1 MHz，CK_CNT 每拍 1 微秒 */
    TIM2->ARR   = 999;   /* 数 1000 拍一个载波周期，载波 1000 Hz */
    TIM2->CCR1  = ccr1;  /* 占空比 = CCR1 / 1000 */
    TIM2->CCMR1 = TIM_CCMR1_OC1M_2 | TIM_CCMR1_OC1M_1 | TIM_CCMR1_OC1PE; /* PWM 模式 1，CCR1 预装 */
    TIM2->EGR   = TIM_EGR_UG;  /* 初始化各寄存器，预装值进影子寄存器 */
    TIM2->SR    = ~TIM_SR_UIF; /* UG 会把 UIF 带起来，顺手清掉 */
    TIM2->CCER |= TIM_CCER_CC1E; /* 把 OC1 送到引脚上 */
    TIM2->CR1  |= TIM_CR1_CEN;   /* 开计数器 */
}
```

编译命令照[预分频、重装与更新事件那页](./02-prescale-and-reload)的路数，输出咱们截了关键的一段，完整反汇编就是 scratch 目录里的 tim2_pwm.dis 和 tim2_capture.dis 两份：

```output
  38:	629a      	str	r2, [r3, #40]	@ 0x28
  4a:	6353      	str	r3, [r2, #52]	@ 0x34
  50:	2268      	movs	r2, #104	@ 0x68
  52:	619a      	str	r2, [r3, #24]
  90:	40021000 	.word	0x40021000
  94:	40010800 	.word	0x40010800
```

反汇编咱们核了三处落点。PSC 进了基地址加 0x28，CCR1 进了加 0x34，跟[名单那页](./01-timer-family)量出来的偏移对上了。CCMR1 写进去的 104 也就是十六进制的 0x68，拼的是 OC1M 的 110 加 OC1PE 的位。字面池里的 0x40010800 是 GPIOA、0x40021000 是 RCC 的落点，都是[内存地图](../../03-memory/01-memory-map/02-f103-on-the-map)上的熟客。这段代码还没上过咱们的板子，PA0 出来的波形长什么样，得您烧了才知道：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们拿杜邦线把 PA0 接到 LED 加限流电阻上就行）。
要观察什么：咱们烧进 tim2_pwm_setup，再让 CCR1 从 0 加到 1000、加了回来，看灯的亮度怎么走。
预期现象：咱们应当看到 LED 渐亮再渐灭地循环，理由是 15.3.9 节写的占空比由 CCRx 定，CCR1 每涨一档的时候，高电平的宽度就多了一微秒。
手册依据：RM0008 Rev 21 的 15.3.9、15.4.7、15.4.9 节，外加 9.4.2 节的 TIM2_REMAP 表。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 量一个脉冲的宽度

反过来的活儿也归通道管。外面来了脉冲，您想知道它的高电平持续了多久，办法就是输入捕获：TIx（输入通道的信号）上出现了选定的边沿，硬件就把计数器的当下值抓进 CCRx，CCxIF（这次捕获完成的事件标志）也跟着置了起来，软件随后读 CCRx 就行了，抓完的 CCRx 还是只读的<RefLink id="6" preview="RM0008 Rev 21, 15.3.5 Input capture mode：捕获时 CCRx 锁存计数器的值，CCxIF 置起" />。量宽度要抓的是两个边沿，差出来的才是宽度。

手册有个现成的做法，15.3.6 节的 PWM 输入模式：通道 1 和通道 2 都接在 TI1 上，通道 1 抓的是上升沿、通道 2 抓的是下降沿，从模式控制器拿 TI1FP1 当它的触发、配成的是复位模式，上升沿一到就把计数器清了零。这么接完，CCR2 里躺着的直接就是高电平宽度，CCR1 里装的是整个周期，差值都不用您减<RefLink id="6" preview="RM0008 Rev 21, 15.3.6 PWM input mode：CCR1 装周期、CCR2 装高电平宽度" />。手册的注脚提醒过咱们，这个模式只能落在 CH1 和 CH2 的身上，因为从模式控制器接得住的只有 TI1FP1 和 TI2FP2（TI1、TI2 两路输入信号滤波之后送给从模式控制器的线），咱们用 TIM2 的头两个通道正好。SMCR（就是从模式控制器的寄存器）里的两个开关，TS 写 101 选的是 TI1FP1，SMS 写 100 选的是复位模式<RefLink id="7" preview="RM0008 Rev 21, 15.4.3 TIMx_SMCR：TS=101 选 TI1FP1，SMS=100 复位模式" />。

```c
/* 这份文件只编不烧录，验证本页输入捕获（PWM 输入模式）的寄存器写法能过编译。
 * 基地址与位定义来自 CMSIS 头文件 stm32f103xb.h。 */
#include "stm32f103xb.h"

void tim2_capture_setup(void)
{
    RCC->APB2ENR |= RCC_APB2ENR_IOPAEN; /* 开 GPIOA 的钟 */
    RCC->APB1ENR |= RCC_APB1ENR_TIM2EN; /* 开 TIM2 的钟 */
    GPIOA->CRL = (GPIOA->CRL & ~0xFu) | 0x4u; /* PA0 浮空输入：被测脉冲从这里进来 */
    TIM2->PSC   = 63;    /* CK_CNT = 1 MHz，捕获读数每格 1 微秒 */
    TIM2->ARR   = 0xFFFF; /* 数满 65536 拍才回卷，量程 65.535 毫秒 */
    TIM2->CCMR1 = TIM_CCMR1_CC1S_0 | TIM_CCMR1_CC2S_1; /* CC1、CC2 都接在 TI1 上 */
    TIM2->CCER  = TIM_CCER_CC2P | TIM_CCER_CC1E | TIM_CCER_CC2E; /* CC1 上升沿、CC2 下降沿 */
    TIM2->SMCR  = TIM_SMCR_TS_2 | TIM_SMCR_TS_0 | TIM_SMCR_SMS_2; /* TI1FP1 触发，复位模式 */
    TIM2->CR1  |= TIM_CR1_CEN; /* 开计数器 */
    /* 之后读 TIM2->CCR2 得高电平宽度，读 TIM2->CCR1 得整个周期，单位都是微秒 */
}
```

几处写法跟输出那版是反着来的，咱们念一遍给您。PA0 配的是 CNF 写 01、MODE 写 00 的浮空输入，复位值待的就是这一档。CC1S 咱们写 01、CC2S 写 10，两个通道就从输出翻成了输入，IC2（通道 2 的输入捕获支路）也接到了 TI1 上<RefLink id="2" preview="RM0008 Rev 21, 15.4.7，CC1S=01 与 CC2S=10：两个通道都接 TI1" />。CCER 里 CC1P 保持 0 抓的是上升沿，CC2P 写 1 抓的就是下降沿，把 CC1E 和 CC2E 置了起来，放行的是这两次捕获<RefLink id="5" preview="RM0008 Rev 21, 15.4.9，CC1P as input：0 抓上升沿、1 抓下降沿" />。手册还提过一条写的顺序，CCxS 只在通道关着的时候才动得了，所以咱们的次序是 CCMR1 在前、CCER 在后，这个次序咱们别倒<RefLink id="2" preview="RM0008 Rev 21, 15.4.7：CCxS 只在 CCxE=0 时可写" />。量程有一条要注意的，16 位的计数器数满 65.536 毫秒就回卷了一圈，量宽脉冲的时候就把 PSC 调大，代价是每一格都变粗了。读数的时机也有讲究，手册提醒咱们读 CCRx 要读在清标志的前头，反过来读的话，两次捕获挤在一起时您会漏掉过捕（CCxOF，上一次捕获没人读就被新的盖掉时置起的标志）<RefLink id="6" preview="RM0008 Rev 21, 15.3.5：读数据要在读过捕标志之前" />。被测的信号从哪来，板上得给您接一个信号源：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，拿另一路定时器的 PWM 输出接进 PA0，一根杜邦线就够用的）。
要观察什么：咱们拿调试器读 CCR1 和 CCR2 的读数，再用逻辑分析仪对同一根线的数。
预期现象：咱们读回的 CCR2 应当约等于脉冲的高电平宽度，CCR1 对应的约是整个周期，两者的差就是低电平的宽度，理由是 15.3.6 节写的复位模式让计数器从上升沿起数。
手册依据：RM0008 Rev 21 的 15.3.5、15.3.6、15.4.3、15.4.9、15.4.13 节。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 全章自检

这一页收的是定时器整章的尾。前面的三页加这一页，咱们走的主线是四个问题：这颗芯片里住着的是哪几个定时器，时基三件套怎么配出您要的周期，更新事件咱们该用轮询还是中断去接，通道又怎么拿去干出方波、量脉冲的活儿。下面这些题您都能答上来，这一章就算真过关了：

- 时基三件套是哪三个寄存器、各管什么？看[定时器名单与内部结构](./01-timer-family)。
- APB1 跑 32 MHz，为什么挂在它上面的定时器数的是 64 MHz？看[预分频、重装与更新事件](./02-prescale-and-reload)。
- PSC 写 6399、ARR 写 9999，更新事件多久来一次？两个数为什么都写的是个数减一？
- 更新事件来了，轮询和中断各在什么场合更合适？看[轮询与更新中断](./03-poll-or-interrupt)。
- PWM 模式 1 向上计数时，OCxREF 什么时候高、什么时候低？占空比的算式是什么？
- PWM 输入模式里，CCR1 和 CCR2 各装的是什么数？

定时器到这儿就全走完了。下一站咱们去串口那一章，把模板里留下的那句 hello 读回来。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="AN4013: STM32 cross-series timer overview"
    chapter="Overview 与 Table 6"
    quotes="General-purpose timers are used with any application for: output comparison (timing and delay generation), one-pulse mode, input capture (for external signal frequency measurement), sensor interface (encoder, hall sensor)."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.3.9 PWM mode 与 15.4.7 TIMx_CCMR1"
    quotes="duty cycle determined by the value of the TIMx_CCRx register || OCxREF is high as long as TIMx_CNT <TIMx_CCRx else it becomes low || the user has to initialize all the registers by setting the UG bit || 110: PWM mode 1 ... channel 1 is active as long as TIMx_CNT<TIMx_CCR1 || OC1PE: 1: Preload register on TIMx_CCR1 enabled. || CC1S bits are writable only when the channel is OFF || 01: IC1 is mapped on TI1 || 10: IC2 is mapped on TI1"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="7.2 Reset and clock control"
    quotes="otherwise, they are set to twice (×2) the frequency of the APB domain"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="9.2.1 GPIOx_CRL 与 9.4.2 AFIO_MAPR"
    quotes="TIM2_REMAP[1:0]=00: No remap (CH1/ETR/PA0, CH2/PA1, CH3/PA2, CH4/PA3) || 10: Alternate function output Push-pull"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.4.9 TIMx_CCER"
    quotes="CC1E: 1: On - OC1 signal is output on the corresponding output pin. || 0: capture is done on a rising edge of IC1. 1: falling edge."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.3.5 Input capture mode 与 15.3.6 PWM input mode"
    quotes="the Capture/Compare registers (TIMx_CCRx) are used to latch the value of the counter after a transition detected by the corresponding ICx signal || it is recommended to read the data before the overcapture flag || measure the period (in TIMx_CCR1) and the duty cycle (in TIMx_CCR2) of the PWM applied on TI1 || usable only with the TIMx_CH1/TIMx_CH2 signals"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    chapter="15.4.3 TIMx_SMCR"
    quotes="TS: 101: Filtered Timer Input 1 (TI1FP1) || SMS: 100: Reset mode - Rising edge of the selected trigger input (TRGI) reinitializes the counter"
  />
</ReferenceCard>
