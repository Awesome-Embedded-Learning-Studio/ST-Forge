---
title: 算一个节拍：时钟配置怎样变成时间间隔
description: 拿一份时钟配置，怎么算出一毫秒延时到底有多长：SysTick 的重装值、时钟源和分频三方怎么进公式，模板的 63999 是怎么来的，改了 PLL、换了八分频、少写一个一之后间隔各变成多少。
chapter: 5
order: 5
tags:
  - blue-pill
  - cortex-m3
  - clock
difficulty: intermediate
---

# 算一个节拍：时钟配置怎样变成时间间隔

上一页结尾咱们答应过，要把 HAL_Delay(1000) 的时间算给您看，这一页就来算给您看。您拿到一份时钟配置，想知道一毫秒的实际时长，想知道改了哪一处间隔会跟着变，两个问题咱们用同一个公式回答。算的依据您都见过了，[寄存器那一页](../../04-exceptions/02-systick/01-registers)讲过 SysTick 的四个寄存器，[PLL 那一页](./02-pll-and-sysclk)讲过模板的 64 MHz 是怎么倍出来的。咱们这一页把两边接起来，编一个电脑上跑的小电算器，把四种情形挨个算给您看，最后咱们替时钟树这一章收尾。

## 从配置到间隔的公式

PM0056 的 4.5 节交代了 SysTick 的构造：它是一个 24 位的递减计数器，从咱们写进 LOAD 的重装值一路数下去，数到了零，下一个时钟沿把重装值装了回去<RefLink id="1" preview="PM0056, 4.5 节" />。所以一个节拍间隔里装的节拍时钟周期数，就是重装值加一的和，间隔的公式是这样的：

```
间隔 = (RELOAD + 1) / f_sysTick
```

公式里的 f_sysTick 不一定等于系统时钟。CLKSOURCE 位管的是这件事：咱们把它写成 1，计数器数的就是处理器时钟（AHB 时钟），写成 0 数的就是 AHB 时钟的八分频<RefLink id="2" preview="PM0056, 4.5.1 节 STK_CTRL" />。RM0008 的时钟章节把这半截讲得更直白：RCC 把 AHB 时钟除以八喂给了 SysTick 的外部时钟输入，咱们用哪一路，由咱们在控制寄存器里选<RefLink id="3" preview="RM0008, 7.2 节 Clocks" />。

PM0056 在 4.5.2 节里也给了重装值的算法：您要每 N 个处理器时钟周期中断一次，RELOAD 写的就该是 N 减一，手册给的例子里每 100 个时钟脉冲中断一次，RELOAD 写的就是 99<RefLink id="4" preview="PM0056, 4.5.2 节 STK_LOAD" />。看到这里您就能预判了，64 MHz 之下的一毫秒要数 64000 个周期，RELOAD 该写的就是 63999。这个减一是有来历的，它是从递减计数推出来的，因为数到零本身也占了一个周期。

## 模板里的 63999 是怎么来的

咱们把黄金模板的时钟配置摆出来。SystemClock_Config（`project/0_template/firmware/system.c`）走的是 HSI 除二进 PLL、十六倍频这样的路子，4 MHz 被倍成了 64 MHz，AHB 的分频是一，HCLK 得到的就是 64 MHz。真正配节拍的地方是 HAL_Init：HAL 驱动源文件 `third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c` 的第 160 行调用了 HAL_InitTick，第 237 行执行的是 `HAL_SYSTICK_Config(SystemCoreClock / (1000U / uwTickFreq))`，uwTickFreq 的默认值是 1，所以传进去的是 SystemCoreClock 除以一千。

再往下是 CMSIS 的 SysTick_Config（`third_party/STM32CubeF1/Drivers/CMSIS/Include/core_cm3.h` 的第 1834 行）：它把传入的值减一写进了 LOAD，又把 CTRL 配成了三位全一，咱们照位表对一对，读到的就是数处理器时钟、到零触发异常、开始计数。整条调用链咱们在[从 HAL_InitTick 到 HAL_Delay 那一页](../../04-exceptions/02-systick/02-from-hal-init-to-delay)逐行走读过，这里只取它的结果。

传进去的 SystemCoreClock 是多少，答案写在了机器码里。笔者拿固件探查脚本 `.dsh/rewrite/tools/firmware_probe.sh` 对黄金模板固件跑了反汇编，HAL_InitTick 做了两次除法，一次拿一千除 uwTickFreq 的读数，一次拿 SystemCoreClock 的值除这个商。下面的三段反汇编输出都只截了跟整条调用链相关的几行，无关的指令省掉了，您自己跑一遍能看到完整版：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_InitTick
```

```output
08000224 <HAL_InitTick>:
 8000224:	f44f 737a 	mov.w	r3, #1000	@ 0x3e8
 800022a:	490f      	ldr	r1, [pc, #60]	@ (8000268 <HAL_InitTick+0x44>)
 800022e:	7809      	ldrb	r1, [r1, #0]
 8000230:	4a0e      	ldr	r2, [pc, #56]	@ (800026c <HAL_InitTick+0x48>)
 8000232:	fbb3 f0f1 	udiv	r0, r3, r1
 8000236:	6812      	ldr	r2, [r2, #0]
 800023a:	fbb2 f0f0 	udiv	r0, r2, r0
 800023e:	f000 f893 	bl	8000368 <HAL_SYSTICK_Config>
```

两条 ldr 指令取的地址是 20000004 和 20000000，咱们对照符号表，对上的正好是 uwTickFreq 和 SystemCoreClock：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -iE "uwTick|SystemCoreClock"
```

```output
20000000 D SystemCoreClock
20000004 D uwTickFreq
```

您在源码里看到的 SystemCoreClock 是个变量，它的值由 HAL_RCC_ClockConfig 在运行时写了进去，值的出处是 HAL_RCC_GetSysClockFreq，这个函数的字面池里躺着常数：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_RCC_GetSysClockFreq
```

```output
 80009f4:	40021000 	.word	0x40021000
 80009f8:	007a1200 	.word	0x007a1200
 8000a04:	003d0900 	.word	0x003d0900
```

字面池里的 0x007A1200 是八百万，正是 HSI 本身的频率。咱们把 0x003D0900 换成了十进制正好是四百万，对应的是 HSI 除二之后进 PLL 的那路 4 MHz，这个数咱们在 PLL 那一页就算过。SystemCoreClock 的六千四百万，是 HAL_RCC_GetSysClockFreq 在运行时拿这些常数乘出来的，所以字面池里躺着的只是乘法用的原料，六千四百万这个成品咱们在池子里找不到。最后的减一发生在 HAL_SYSTICK_Config 里，减了之后再写进寄存器：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_SYSTICK_Config
```

```output
08000368 <HAL_SYSTICK_Config>:
 8000368:	3801      	subs	r0, #1
 8000374:	f04f 23e0 	mov.w	r3, #3758153728	@ 0xe000e000
 8000380:	6158      	str	r0, [r3, #20]
 800038a:	619a      	str	r2, [r3, #24]
 800038c:	6119      	str	r1, [r3, #16]
```

r3 里装的是 0xE000E000，加了 20 就是 0xE000E014。PM0056 的内核外设地址表里，0xE000E010 到 0xE000E01F 这一块归了系统定时器，LOAD 的偏移是 0x04，所以 0xE000E014 正是重装值寄存器。链条到这儿对上了：64000000 除以 1000 得出的是 64000，减了一得 63999，咱们把它写进了 LOAD。模板里的一次 HAL_Delay(1000)，数的正是这样的一千个节拍，每个节拍的时间是 64000 个周期。

```mermaid
flowchart LR
    HSI[HSI 8 MHz] --> D2["HSI/2 = 4 MHz"]
    D2 --> PLL["PLL ×16 = 64 MHz"]
    PLL --> HCLK["AHB /1 → HCLK 64 MHz"]
    HCLK --> SRC["SysTick 时钟选择：HCLK 或 HCLK/8"]
    SRC --> RELOAD["RELOAD = SystemCoreClock/1000 − 1 = 63999"]
    RELOAD --> TICK["每 64000 周期一次异常"]
    TICK --> UWTICK["uwTick +1"]
    UWTICK --> DELAY["HAL_Delay(1000) 数满 1000 个节拍"]
```

## 把公式编成电算器，真跑一遍

手算是容易错的，所以笔者把公式写成了一个电脑上跑的小程序，放在了 `.dsh/rewrite/scratch/05-calculate-a-tick/tickcalc.c`。它吃的是三个参数，节拍时钟多少赫兹、分频是一还是八、重装值写了多少，报出实际间隔、相对一毫秒的偏差，还有 HAL_Delay(1000) 实际经过的时间：

```c
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
  if (argc != 4) {
    fprintf(stderr, "用法: %s <时钟Hz> <分频> <RELOAD>\n", argv[0]);
    return 1;
  }
  double clock_hz = atof(argv[1]);
  long   div      = atol(argv[2]);
  long   reload   = atol(argv[3]);

  double tick_hz = clock_hz / div;          /* CLKSOURCE=1 时 div=1，=0 时 div=8 */
  double period_us = (reload + 1) * 1e6 / tick_hz;
  double dev_pct   = (period_us - 1000.0) / 1000.0 * 100.0;
  double delay1000 = period_us / 1000.0 * 1000.0; /* 数满 1000 个节拍的真实毫秒数 */

  printf("节拍时钟     = %g Hz (%ld/%ld)\n", tick_hz, (long)clock_hz, div);
  printf("每次计数     = %ld + 1 = %ld 个周期\n", reload, reload + 1);
  printf("实际间隔     = %.4f us = %.6f ms\n", period_us, period_us / 1000.0);
  printf("相对一毫秒   = %+.4f%%\n", dev_pct);
  printf("HAL_Delay(1000) 实际经过 = %.2f ms\n", delay1000);
  return 0;
}
```

咱们把它编译好，编译完了就运行，把上一节反汇编里读出来的真实配置喂进去核对，再把三种改动各跑了一遍：

```bash
cc -O2 -o tickcalc tickcalc.c
./tickcalc 64000000 1 63999
./tickcalc 72000000 1 63999
./tickcalc 64000000 8 63999
./tickcalc 64000000 1 63998
```

```output
节拍时钟     = 6.4e+07 Hz (64000000/1)
每次计数     = 63999 + 1 = 64000 个周期
实际间隔     = 1000.0000 us = 1.000000 ms
相对一毫秒   = +0.0000%
HAL_Delay(1000) 实际经过 = 1000.00 ms
节拍时钟     = 7.2e+07 Hz (72000000/1)
每次计数     = 63999 + 1 = 64000 个周期
实际间隔     = 888.8889 us = 0.888889 ms
相对一毫秒   = -11.1111%
HAL_Delay(1000) 实际经过 = 888.89 ms
节拍时钟     = 8e+06 Hz (64000000/8)
每次计数     = 63999 + 1 = 64000 个周期
实际间隔     = 8000.0000 us = 8.000000 ms
相对一毫秒   = +700.0000%
HAL_Delay(1000) 实际经过 = 8000.00 ms
节拍时钟     = 6.4e+07 Hz (64000000/1)
每次计数     = 63998 + 1 = 63999 个周期
实际间隔     = 999.9844 us = 0.999984 ms
相对一毫秒   = -0.0016%
HAL_Delay(1000) 实际经过 = 999.98 ms
```

咱们把四种情形汇总成了下面的表格，您对照着看：

| 情形 | 节拍时钟 | 分频 | RELOAD | 实际间隔 | 相对一毫秒 | HAL_Delay(1000) 实际经过 |
|------|----------|------|--------|----------|------------|--------------------------|
| 模板原样 | 64 MHz | 1 | 63999 | 1.000000 ms | +0.0000% | 1000.00 ms |
| PLL 改 72 MHz，节拍没重配 | 72 MHz | 1 | 63999 | 0.888889 ms | −11.1111% | 888.89 ms |
| 节拍时钟换八分频 | 8 MHz | 8 | 63999 | 8.000000 ms | +700.0000% | 8000.00 ms |
| 重装值少写一个一 | 64 MHz | 1 | 63998 | 0.999984 ms | −0.0016% | 999.98 ms |

表里的四种情形，咱们各说一句。模板原样那一行对上的是上一节反汇编读出来的真实配置，喂进电算器算出来的是一毫秒整、偏差为零，公式、HAL 调用链、机器码三方都对上了。

PLL 改 72 MHz 那一行的前提，咱们要交代清楚。如果您走 HAL 的正路改时钟，HAL_RCC_ClockConfig 会在结尾更新 SystemCoreClock 的值，还会重调一遍 HAL_InitTick（`third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_rcc.c` 的第 941 到 945 行），所以纯 HAL 流程里节拍是自动跟上的。这一行算的是别的写法：您绕开 HAL 直接写 RCC 寄存器把倍频改成了 72 MHz，或者改完了时钟却忘了让 HAL 重配节拍。这时 LOAD 还按旧的 64 MHz 停在 63999，可计数器数的是 72 MHz 的时钟，一个节拍缩到了 0.889 毫秒，名义上的一秒，实际只等了 889 毫秒，比您要的短了一成多。

八分频那一行改的是 CTRL 里的 CLKSOURCE 位，咱们把它写成零之后，计数器数的是 HCLK 的八分之一。HCLK 的 64 MHz 除上八是 8 MHz，LOAD 里还是原来的 63999，一个节拍却从一毫秒涨到了八毫秒，延时直接翻了八倍。选八分频的路子在例程里很常见，很多裸机例程故意选八分频再配个小的重装值，省掉了 24 位装不下的尴尬。您用哪一路时钟，就把哪一路的频率代进公式，八分频的也不例外。

少写一个一说的情形，是把 63999 写成了 63998。偏差落在了万分之 0.16 左右（和 −0.0016% 是同一个数），一个节拍少了 15.6 纳秒，您掐表也看不出来，但它是累积的，每秒少了 15.6 微秒，跑满了一个小时，您的延时一共短了约 56 毫秒。做实时采样的应用里，这样的漂移量足够让周期错位。反过来多写了一个也一样错，公式里的加一减一不能凭感觉，咱们建议算完拿电算器核一遍。

## 真板上读回寄存器核对

以上都是咱们在电脑上算出来的，板上运行的 LOAD 里装的是不是 63999，咱们得靠调试器读寄存器来核对。咱们留了一个槽位，等咱们在真板上验证过后再填：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读内存映射寄存器的读数就行）。
要观察什么：程序跑进了 main 之后，咱们读两个地址，0xE000E014 处的 LOAD，还有 0xE000E010 处的 CTRL。
预期现象：咱们读回的 LOAD 应当是 63999（0xF9FF），咱们读回的 CTRL 应当带上 CLKSOURCE、TICKINT、ENABLE 三位，理由是 HAL_InitTick 传了 64000 进 HAL_SYSTICK_Config，CMSIS 减了一写入，并且把三位配成了一。
手册依据：PM0056 的第 4.5 节有 0xE000E010 到 0xE000E01F 的系统定时器地址表，LOAD 的偏移是 0x04。
记录：待填的模板，咱们还没在开发板上验证过这一项。
:::

## 合上文档，自检一下

这一页收的是时钟树这一章的尾。咱们合上文档、不查资料，把这一章各页的问题各自答一遍，答不上来的再翻回去：

- 咱们数过的四个时钟源各叫什么、多准，模板用的是哪一个？
- HSI 进 PLL 之前的那次除二是为什么，倍频的上限是多少兆赫兹，模板的 64 MHz 是几乘几出来的？
- AHB、APB1、APB2 在模板里跑的是多少兆赫兹，挂 APB1 的定时器为什么也是 64？
- 外设的时钟默认开着还是关着，写寄存器之前咱们要做什么，MCO 能送出去的钟有哪几种？
- 64 MHz 之下咱们该把 RELOAD 写成多少，这个数是从哪个公式来的，公式里的哪个量决定它跟着时钟走？
- 时钟改成了 72 MHz 之后，RELOAD 的值要改成多少，换成了八分频又是多少？咱们拿本页的电算器算一下，跟表里的数对不对得上。

前两问您回[时钟源那一页](./01-clock-sources)和[PLL 那一页](./02-pll-and-sysclk)，中间两问您回[分频那一页](./03-buses-and-prescalers)和[外设时钟开关那一页](./04-peripheral-clock-gates)，后两问就落在了这一页的公式和电算器里。时钟树到这里走完了，您手里有了从晶振到节拍的完整一条链，下一章咱们去读链接与运行时，看程序是怎么被装进内存跑起来的。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.5 SysTick timer (STK)"
    quotes="The processor has a 24-bit system timer, SysTick, that counts down from the reload value to zero, reloads (wraps to) the value in the LOAD register on the next clock edge, then counts down on subsequent clocks."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.5.1 STK_CTRL"
    quotes="Bit 2 CLKSOURCE: Clock source selection, 0: AHB/8, 1: Processor clock (AHB) || Reset value: 0x0000 0000"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2 Clocks"
    quotes="The RCC feeds the Cortex® System Timer (SysTick) external clock with the AHB clock (HCLK) divided by 8. The SysTick can work either with this clock or with the Cortex® clock (HCLK), configurable in the SysTick Control and Status register."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.5.2 STK_LOAD"
    quotes="To generate a multi-shot timer with a period of N processor clock cycles, use a RELOAD value of N-1. For example, if the SysTick interrupt is required every 100 clock pulses, set RELOAD to 99. || The RELOAD value can be any value in the range 0x00000001-0x00FFFFFF."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="内核外设地址映射与 4.5.6 SysTick register map"
    quotes="0xE000E010-0xE000E01F System timer || STK_LOAD Address offset: 0x04"
  />
</ReferenceCard>
