---
title: 预分频、重装与更新事件
description: 咱们拿上一页认全的时基三件套推出一条周期公式，算出模板 64 MHz 下一秒一组的寄存器取值，在电脑上真跑验证，再看运转当中改了预分频或重装值，周期从哪个瞬间跟着变。
chapter: 8
order: 2
tags:
  - blue-pill
  - timer
difficulty: intermediate
---

# 预分频、重装与更新事件

[上一页](./01-timer-family)咱们把时基三件套认全了，收尾时咱们还留了个活口：计数器数到 ARR 就溢出，跟着就发出了更新事件。这一页咱们把这件事兑换成算式，要答的是两个问题。头一个问题问的是，手里定时器的输入钟是 64 MHz，您想要一秒的周期，PSC 和 ARR 该写的数是多少。另一个问题问的是，配好之后您改了预分频或者改了重装值，周期又是从哪个瞬间起跟着变的。算式咱们从手册原文推出来，数咱们在电脑上真跑，寄存器的写法咱们真编译一遍，板上翻引脚的活儿留给实验槽位。

## 从手册原文推公式

周期是由两个数一起定下来的，咱们把手册原文一段段搬出来对。头一个是预分频器的分频比。RM0008 的 15.4.11 节在 TIMx_PSC 的位定义下面写了公式，CK_CNT 是拿 fCK_PSC 除以 PSC 加一得出来的，fCK_PSC 其实就是预分频器前面那口输入钟，咱们开头说的 TIMxCLK 走到这儿就改叫这个名字<RefLink id="1" preview="RM0008 Rev 21, 15.4.11 TIMx_PSC：The counter clock frequency CK_CNT is equal to fCK_PSC / (PSC[15:0] + 1)" />。这里头的加一，跟咱们上一页提醒过的机关对上了：您把 PSC 写成 6399，实际分的就是 6400。写成减一的理由也长在芯片里，15.3.1 节写明的是，预分频器本身是个 16 位的计数器，它替咱们数 0 到 PSC，数满了一圈，才算做完了一次分频，所以寄存器里装的是终点，次数得您自己加一换算。

第二个数是计数器自己的行程。15.3.2 节讲的是向上计数模式：计数器从 0 数到自动重装值（TIMx_ARR 的内容），数到头就归了零重新数，同时还发出了一次计数器溢出事件<RefLink id="2" preview="RM0008 Rev 21, 15.3.2 Upcounting mode：The counter counts from 0 to the auto-reload value, then restarts from 0 and generates a counter overflow event" />。数的是 0 到 ARR，两个端点也一起算了进去，一共走的是 ARR 加一拍，这又是一个数减一的写法：您把 ARR 写成 9999，计数器一圈就走了 10000 拍。溢出接着就换成了更新事件，15.3.1 节写的是，计数器到了溢出、CR1 里的 UDIS（update disable，管着不许发更新事件的一位，咱们平时不写它，复位之后它其实一直是 0，所以事件照发）又是 0 的时候，更新事件就发出来了<RefLink id="3" preview="RM0008 Rev 21, 15.3.1：The update event is sent when the counter reaches the overflow and if the UDIS bit equals 0 in the TIMx_CR1 register" />。管重复次数的 RCR，手册里只给了 TIM1 和 TIM8。咱们对它认节名：14.4.13 节的节名写明的是 TIM1 and TIM8，咱们从通用定时器 15.4 节的 ARR 一路翻到捕获寄存器，其实都没它的条目<RefLink id="11" preview="RM0008 Rev 21, 14.4.13 TIM1 and TIM8 repetition counter register (TIMx_RCR)：节名限定 TIM1 与 TIM8；15.4 一章无对应条目" />。所以 TIM2 到 TIM4 每溢出一次，就换来了一次更新。

两条都搬完了，公式就自己站了出来。咱们要的更新事件每秒来几次，就等于输入钟的频率除以两个减一的乘积：

```text
f(更新事件) = TIMxCLK / ((PSC + 1) × (ARR + 1))
T(更新事件) = (PSC + 1) × (ARR + 1) / TIMxCLK
```

TIMxCLK 是从哪来的，这一页咱们把它交代清楚。咱们这颗芯片上的定时器吃的是内部钟 CK_INT，15.3.3 节写了它的条件：SMCR 里的 SMS 是 000、从模式控制器不接管的时候，CEN 一旦被咱们写成 1，预分频器吃的就是这口内部钟<RefLink id="4" preview="RM0008 Rev 21, 15.3.3 Clock selection：If the slave mode controller is disabled (SMS=000), as soon as CEN is written to 1 the prescaler is clocked by the internal clock CK_INT" />。咱们不碰从模式，上面的条件天然成立。CK_INT 的频率则由 RCC 那边定死，7.2 节写明的是，定时器的钟由硬件自动定下来，APB 预分频是 1 的时候，定时器钟就跟 APB 的频率一样，其余的情况一律翻倍<RefLink id="5" preview="RM0008 Rev 21, 7.2：if the APB prescaler is 1, the timer clock frequencies are set to the same frequency as the APB domain, otherwise twice (×2)" />。模板的 PLL 输出是 64 MHz，APB1 那边分到的是 32 MHz，预分频是 2 而非 1，所以挂在 APB1 的 TIM2 到 TIM4，拿到的 TIMxCLK 就是 64 MHz。翻倍这一步是怎么算的，[时钟站算总线的那一页](../../05-boot-and-clock/02-clock-tree/03-buses-and-prescalers)正面推过一遍。为什么 APB1 跑 32 而定时器拿 64、桥上还发生过什么，[内存系统站的总线矩阵一章](../../03-memory/02-bus-matrix/)留过完整的话，您想追这半截路的话，咱们就从那里走起。

```mermaid
flowchart LR
    A["TIMxCLK<br/>64 MHz"] -->|"÷ (PSC+1) = 6400"| B["CK_CNT<br/>10 kHz"]
    B -->|"数 (ARR+1) = 10000 拍"| C["溢出"]
    C --> D["更新事件，1 Hz"]
```

## 拿公式算一秒

轮到咱们自己动手了。咱们把目标定成一秒：手里是 64 MHz 的钟，咱们要 (PSC+1) 乘上 (ARR+1) 的积，恰好凑出的是 64 000 000。两个数又都得装进 16 位的寄存器里，上限写死在了 65535，所以这个积怎么拆因子，咱们得讲究一下。拆法笔者挑的是 6400 乘 10000：PSC 写 6399，ARR 写的是 9999，这么挑的两边都离上限够远，往后您想微调哪个，咱们都有余量。

算式的验证放在电脑上跑。笔者写了一个 Python 的小程序，咱们把时钟、预分频、重装值一样样喂给它，它算出来的就是周期，顺手把改预分频和改重装值的两组变化也算了出来，源码咱们放在 .dsh/rewrite/scratch/02-prescale-and-reload/ 底下：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-prescale-and-reload
python3 period.py
```

```output
定时器输入钟 TIMxCLK = 64000000 Hz（模板 64 MHz）
一秒一组: PSC=6399, ARR=9999, (PSC+1)*(ARR+1)=64000000, 周期=1.000000 s [16位合法]
改预分频: PSC=12799, ARR=9999, (PSC+1)*(ARR+1)=128000000, 周期=2.000000 s [16位合法]
改重装值: PSC=6399, ARR=4999, (PSC+1)*(ARR+1)=32000000, 周期=0.500000 s [16位合法]
```

三行输出正好是咱们要的三个答案。第一行算出来的是 PSC 的 6399 加 ARR 的 9999，乘出来的积是 64 000 000，周期就凑成了一整秒。咱们在模板里见过的那盏灯，一秒一翻的节拍是 HAL_Delay 数 SysTick 数出来的，这组取值跟它没什么关系，咱们把同样的节拍换成定时器来出，往后您要用定时器接这个活儿，就用咱们算的这组数。第二行里咱们把 PSC 从 6399 改成了 12799，ARR 咱们原样没动，分频就翻了一倍，周期从一秒变成了两秒：预分频器管的是粗调，但一步下去就是翻倍或减半的幅度。第三行里 PSC 咱们没动，ARR 从 9999 改成了 4999，计数终点减了半，周期就从一秒变成了半秒：重装值管的是细调，周期就跟着它线性地走。您往后配定时器就拿这个手感，拿 PSC 把 CK_CNT 调成一个好算的整频，剩下的零头交给 ARR 去精确凑。

::: warning
两个寄存器写的都是个数减一。您把 PSC 写成 6400，分的就是 6401。您把 ARR 写成 9999，数的才是 10000 拍。照字面直读的话多半差一拍，一拍在 10 kHz 的 CK_CNT 上就是 0.1 毫秒，这个误差您别忘了。15.4.12 节还写了一条边界：ARR 写 0 的话计数器就停住了，因为它数 0 到 0 是走不通的<RefLink id="6" preview="RM0008 Rev 21, 15.4.12 TIMx_ARR：The counter is blocked while the auto-reload value is null, reset value 0xFFFF" />。
:::

## 写法落到寄存器上

算出来的数怎么写进 TIM2，咱们把流程排成五步：把 PSC 和 ARR 的数写进去，让 UG 替咱们敲一次更新事件，新值就立刻进了影子寄存器，顺手清掉事件带出来的标志，最后咱们再开计数器。代码放在同一个 scratch 目录的 tim_config.c 里，咱们只做交叉编译、不做链接，烧录的活儿留给实验槽位：

```c
/* 这份文件只编不烧录，验证正文里的寄存器写法能过编译。
 * TIM2 的基地址、TIM_TypeDef 结构体都来自 CMSIS 头文件 stm32f103xb.h。 */
#include "stm32f103xb.h"

void tim2_one_second_setup(void)
{
    TIM2->PSC = 6399;  /* 6400 分频：64 MHz / 6400 = 10 kHz，写的是个数减一 */
    TIM2->ARR = 9999;  /* 数 10000 拍溢出：10 kHz / 10000 = 1 Hz，写的是个数减一 */
    TIM2->EGR = TIM_EGR_UG;   /* 软件生成一次更新事件，让 PSC、ARR 立即进影子寄存器 */
    TIM2->SR  = ~TIM_SR_UIF;  /* UG 会把 UIF 置起来，顺手清掉，别给后面留一个假更新 */
    TIM2->CR1 |= TIM_CR1_CEN; /* 开计数器 */
}
```

五步当中咱们还没打过交道的是 UG 那一下，这里得跟您交代清楚。EGR 的全名是事件生成寄存器，它的第 0 位叫 UG，咱们往 UG 写 1，它就重新初始化了计数器、把各寄存器更新一遍，写完了硬件自动把它清零<RefLink id="7" preview="RM0008 Rev 21, 15.4.6 TIMx_EGR：Bit 0 UG, re-initialize the counter and generates an update of the registers, automatically cleared by hardware" />。为什么要补这一下，理由在咱们上一页讲过的缓冲机关里：PSC 的新分频比，要等下一个更新事件来了才生效<RefLink id="8" preview="RM0008 Rev 21, 15.3.1 Prescaler description：the new prescaler ratio is taken into account at the next update event" />。要是咱们只写 PSC 就开跑，头一个周期用的还是旧的分频比，周期就不准了。咱们手动敲一次 UG，新旧值就在起点上对齐了。代码里清的标志是状态寄存器 TIMx_SR 的 UIF，15.4.5 节写明的是，UIF 由硬件在更新事件发生的时候置起，清除的活儿归软件<RefLink id="9" preview="RM0008 Rev 21, 15.4.5 TIMx_SR：Bit 0 UIF, set by hardware on an update event, cleared by software" />，而 UG 引发的正是一次更新事件，所以它会把 UIF 带起来，咱们顺手抹掉，免得给下一页留了一个假更新。

编译和反汇编的命令、输出，咱们原样贴在下面。反汇编里咱们专门看了两条 str：PSC 写到了基地址加 0x28 的位置，ARR 写到了加 0x2C，落点跟上一页从 CMSIS 结构体里量出来的偏移一模一样：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-prescale-and-reload
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c \
 -DSTM32F103xB \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include \
 tim_config.c -o tim_config.o
arm-none-eabi-objdump -d tim_config.o
```

```output
tim_config.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <tim2_one_second_setup>:
   0:	b480      	push	{r7}
   2:	af00      	add	r7, sp, #0
   4:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
   8:	f641 02ff 	movw	r2, #6399	@ 0x18ff
   c:	629a      	str	r2, [r3, #40]	@ 0x28
   e:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
  12:	f242 720f 	movw	r2, #9999	@ 0x270f
  16:	62da      	str	r2, [r3, #44]	@ 0x2c
  18:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
  1c:	2201      	movs	r2, #1
  1e:	615a      	str	r2, [r3, #20]
  20:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
  24:	f06f 0201 	mvn.w	r2, #1
  28:	611a      	str	r2, [r3, #16]
  2a:	f04f 4380 	mov.w	r3, #1073741824	@ 0x40000000
  2e:	681b      	ldr	r3, [r3, #0]
  30:	f04f 4280 	mov.w	r2, #1073741824	@ 0x40000000
  34:	f043 0301 	orr.w	r3, r3, #1
   38:	6013      	str	r3, [r2, #0]
   3a:	bf00      	nop
   3c:	46bd      	mov	sp, r7
   3e:	bc80      	pop	{r7}
   40:	4770      	bx	lr
```

输出里露脸的基地址 0x40000000，正是 TIM2 在 APB1 上的落点，上一页咱们跟寄存器边界地址表对过它了。这段代码咱们还没在板子上跑过，烧录和观察留给下面的槽位。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，一根 GPIO 引脚接在 TIM2 的更新节奏上，间隔咱们拿秒表或逻辑分析仪来量）。
要观察什么：咱们把 tim_config.c 里的五步配上，挑一个顺手的输出引脚，咱们在更新事件里把它翻转一下，量的就是翻转的间隔。
预期现象：咱们量到的间隔应当是一秒一次，理由是 64 MHz 的钟除以 6400、再除以 10000，得到的恰好是 1 Hz。咱们把 PSC 改成 12799 之后，间隔就应当跟着变成两秒了。
手册依据：RM0008 Rev 21 的 15.4.11、15.4.12、15.3.1 与 7.2 节，取值的换算用的是本页的公式。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 运转中改数，周期何时变

还有一种情况您迟早碰得上：定时器正跑着，程序半路改了 PSC 或 ARR，那新周期又是从哪个瞬间起算的。答案上一页铺好了，咱们把它跟公式接上。咱们拿 PSC 这一边打头，手册写明这个控制寄存器带了缓冲，新的分频比要从下一个更新事件起才生效，15.3.1 节的图 101 和图 102 画的就是分频比在运转当中改的过程，图里的分频比从 1 改到了 2，又从 1 改到了 4，改的时刻都定在了溢出的那一拍上<RefLink id="10" preview="RM0008 Rev 21, 15.3.1 Prescaler description 与 Figure 101/102：prescaler ratio changed on the fly, new ratio taken into account at the next update event" />。所以改 PSC 并不打断当前周期，它把这个完整的周期跑完，到了下一个周期才用新数。

ARR 那一侧的生效时机由 ARPE 位定，上一页咱们讲过：ARPE 是 1 的时候新值等更新事件一起搬进影子寄存器，ARPE 是 0 的时候立刻生效。立刻生效有一个后果值得您掂量：计数器正数到了 5000，您把 ARR 从 9999 改成 4999，终点突然出现在了身后，计数器就一路数到了 65535 再归零重数，这一趟多走的是六万多拍，比您想要的周期长得多。运转中改数配上 ARPE 等更新的话，前后两个周期都是完整的，所以笔者建议您改 ARR 之前把 ARPE 置上。

改数的手感拿公式一算就有。周期跟 (PSC+1) 乘 (ARR+1) 的积成正比，您把 PSC 翻一倍，周期就跟着翻了倍，您把 ARR 减半，周期就跟着减了半，两组变化咱们在 period.py 的输出里都真跑过了。想要更细的调节步子就两头搭配：CK_CNT 提高了十倍之后，ARR 的每一拍就细了十倍，同样的位数能凑出更细的分辨率，这笔换算您到了[扩展：PWM 与输入捕获](./04-pwm-and-capture)那一页会算得更勤。

到这一页收尾的时候，一秒的取值咱们算出来了，寄存器的写法也编过了，更新事件就每秒来一次了。可事件来了之后程序怎么知道，您是该查标志还是该开中断，这些是[轮询与更新中断](./03-poll-or-interrupt)那一页的正题，咱们下一页见。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.4.11 TIMx prescaler (TIMx_PSC)"
    quotes="The counter clock frequency CK_CNT is equal to fCK_PSC / (PSC[15:0] + 1). || PSC contains the value to be loaded in the active prescaler register at each update event"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.3.2 Counter modes, Upcounting mode"
    quotes="The counter counts from 0 to the auto-reload value (content of the TIMx_ARR register), then restarts from 0 and generates a counter overflow event. || Else the update event is generated at each counter overflow."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.3.1 Time-base unit"
    quotes="The update event is sent when the counter reaches the overflow (or underflow when downcounting) and if the UDIS bit equals 0 in the TIMx_CR1 register."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.3.3 Clock selection"
    quotes="If the slave mode controller is disabled (SMS=000 in the TIMx_SMCR register), then the CEN, DIR (in the TIMx_CR1 register) and UG bits (in the TIMx_EGR register) are actual control bits. As soon as the CEN bit is written to 1, the prescaler is clocked by the internal clock CK_INT."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="7.2 Clocks"
    quotes="The timer clock frequencies are automatically fixed by hardware. There are two cases: if the APB prescaler is 1, the timer clock frequencies are set to the same frequency as that of the APB domain to which the timers are connected, otherwise, they are set to twice (×2) the frequency of the APB domain"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.4.12 TIMx auto-reload register (TIMx_ARR)"
    quotes="The counter is blocked while the auto-reload value is null. || Reset value: 0xFFFF"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.4.6 TIMx event generation register (TIMx_EGR)"
    quotes="Bit 0 UG: Update generation. This bit can be set by software, it is automatically cleared by hardware. 1: Re-initialize the counter and generates an update of the registers."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.3.1 Prescaler description"
    quotes="It can be changed on the fly as this control register is buffered. The new prescaler ratio is taken into account at the next update event."
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.4.5 TIMx status register (TIMx_SR)"
    quotes="Bit 0 UIF: Update interrupt flag. This bit is set by hardware on an update event. It is cleared by software."
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="15.3.1 Prescaler description, Figure 101 and Figure 102"
    quotes="Figure 101. Counter timing diagram with prescaler division change from 1 to 2 || Figure 102. Counter timing diagram with prescaler division change from 1 to 4"
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="14.4.13 TIM1 and TIM8 repetition counter register (TIMx_RCR)"
    quotes="14.4.13 TIM1 and TIM8 repetition counter register (TIMx_RCR)：重复计数器的条目只开在 TIM1 与 TIM8 的第 14 章，通用定时器一章（15.4）没有对应条目"
  />
</ReferenceCard>
