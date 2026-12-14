---
title: 公共底座与 main.c
description: 读模板的 firmware/ 三样与 main.c：HSI 二分频再十六倍频到 64 MHz 的时钟清单、HAL 模块开关、没人调用却每毫秒被硬件喊一次的 SysTick_Handler，以及二十四行点灯代码里每一行的来路，最后把 HAL_GPIO_WritePin 反汇编出来，跟咱们前面手算过的 BSRR 对号。
chapter: 0
order: 4
tags:
  - blue-pill
  - toolchain
difficulty: beginner
---

# 公共底座与 main.c

上一页咱们把[链接脚本](./03-linker-script)读完，Flash 和 SRAM 这两块内存已经在一张地图上分完了。这一页咱们接着读模板剩下的部分，也就是 firmware/ 里的三样公共底座，加上咱们最关心的 main.c。读完了您应当能答上两个问题，一个是模板的 CPU 跑在多少兆赫兹、这个数是谁配出来的，另一个是二十四行点灯代码的每一行各自干了什么事。

## firmware/：复制一百次也不动的公共底座

firmware/ 这个名字就是它的地位：公共底座。里面住的是管时钟的 system.c、管 HAL 开关的 stm32f1xx_hal_conf.h，末了还有链接脚本，咱们数下来一共是三样。因为三样文件管的事跟应用无关，所以应用换了样子，底座还是原来的底座，咱们复制一百个新工程也基本不动它们。

三样里最有内容的是 system.c，咱们把它整个搬出来看，一共就这么多行：

```c
#include "stm32f1xx_hal.h"

void SystemClock_Config(void) {
  RCC_OscInitTypeDef osc = {0};
  osc.OscillatorType = RCC_OSCILLATORTYPE_HSI;
  osc.HSIState = RCC_HSI_ON;
  osc.HSICalibrationValue = RCC_HSICALIBRATION_DEFAULT;
  osc.PLL.PLLState = RCC_PLL_ON;
  osc.PLL.PLLSource = RCC_PLLSOURCE_HSI_DIV2; /* 4MHz  */
  osc.PLL.PLLMUL = RCC_PLL_MUL16;             /* 64MHz */
  HAL_RCC_OscConfig(&osc);

  RCC_ClkInitTypeDef clk = {0};
  clk.ClockType = RCC_CLOCKTYPE_SYSCLK | RCC_CLOCKTYPE_HCLK |
                  RCC_CLOCKTYPE_PCLK1 | RCC_CLOCKTYPE_PCLK2;
  clk.SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK;
  clk.AHBCLKDivider = RCC_SYSCLK_DIV1; /* HCLK  = 64MHz */
  clk.APB1CLKDivider = RCC_HCLK_DIV2;  /* APB1  = 32MHz */
  clk.APB2CLKDivider = RCC_HCLK_DIV1;  /* APB2  = 64MHz */
  HAL_RCC_ClockConfig(&clk, FLASH_LATENCY_2);
}

void _init() {}

void SysTick_Handler(void) { HAL_IncTick(); }
```

咱们把时钟的配置读成一张清单，它全靠芯片内部的 HSI 振荡器干活。HSI 是 High Speed Internal 的缩写，是出厂就定在 8 MHz 的片内电阻振荡器，它的好处是不依赖板上的晶振。它头一道工序做的是二分频，出来的 4 MHz 送进 PLL（锁相环倍频器，一种把频率乘上去的电路），乘十六之后得到的才是 64 MHz。后面的分频再往下派：HCLK 拿到的是全额的 64 MHz，APB1 慢了半拍，分到了 32 MHz，因为它的上限是 36 MHz，咱们得给它留余量<RefLink id="1" preview="RM0008 Rev 21, 3.1：APB1 is limited to 36 MHz" />。APB2 跑满速的 64 MHz，手册没给它设这样的上限。其中分频与倍频落在 system.c 的这三行上：

```c
osc.OscillatorType = RCC_OSCILLATORTYPE_HSI;
osc.PLL.PLLSource = RCC_PLLSOURCE_HSI_DIV2; /* 4MHz  */
osc.PLL.PLLMUL = RCC_PLL_MUL16;             /* 64MHz */
```

HAL_RCC_ClockConfig 的第二个参数是 FLASH_LATENCY_2，咱们值得停下来多看它一眼。64 MHz 的 CPU 跑得比 Flash 快，取指令的时候 Flash 得多等一两拍才把数据备好，这两拍的名字叫等待周期。手册把等待周期的要求列得很清楚，SYSCLK 落在 48 到 72 MHz 之间的时候就得插两级，所以这里恰好填的是 2，咱们是照手册的表选的数<RefLink id="2" preview="RM0008 Rev 21, 3.3.3：2 wait states for 48 to 72 MHz" />。为什么倍频恰好取十六、配到 64 就收手，这个数的选择咱们在[启动与时钟那一章里算 PLL 倍频的那一页](../../05-boot-and-clock/02-clock-tree/02-pll-and-sysclk)算清楚。

64 这个数您要上心，模板的主频就是 64 MHz，咱们别记成 72。这颗芯片的最高频率确实是 72 MHz，但那个数咱们得配 HSE 才够得着，HSE 是 High Speed External 的缩写，指的是板上的外部晶振。手册给 PLLMUL 的告诫也是 PLL 输出不得超过 72 MHz<RefLink id="3" preview="RM0008 Rev 21, 8.3.2：PLL output must not exceed 72 MHz" />。模板故意用片内的 HSI 顶到 64，图的就是不依赖板上的晶振，没焊晶振的克隆板拿过来也能跑。

8 MHz 是咱们要认的另一个数，它的定义住在 stm32f1xx_hal_conf.h 里：

```c
#define HSI_VALUE 8000000U /*!< Value of the Internal oscillator in Hz */
```

HAL 算频率、排 SysTick 的时候，取数的依据全在这页配置里。这页文件的更上面还有一排 HAL_xxx_MODULE_ENABLED 宏，咱们拿它控制哪些外设驱动参与编译，眼下这些开关全都是开的。所以前面 [CMakeLists 那一页](./02-cmakelists)数过的那五十八个 HAL 源文件一个不落全编了进来，扔掉没人用的部分这活儿，交给了链接器。

system.c 的末尾还剩两个短的函数，咱们各看一眼。_init 是空的，它的用途前面 [CMakeLists 那一页](./02-cmakelists)交代过，就是给 C 库初始化钩子准备的落点。SysTick_Handler 的函数体只有一句 HAL_IncTick()，这个函数咱们自己从来不写一行代码去调用它，是硬件按向量表在 SysTick 中断到来的时候喊的。中断这套机制咱们在[异常与中断那一章](../../04-exceptions/)正着学，这里咱们把分工记下来：咱们写函数，硬件负责的是按表喊人。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：时钟配置跑完了之后，咱们读 RCC 的时钟配置寄存器，再读系统频率变量 SystemCoreClock 的读数。
预期现象：咱们读回来的 SystemCoreClock 应当是 64000000，理由是模板的配置把 HSI 二分频后送 PLL 乘了十六。
手册依据：RM0008 Rev 21 第 8.3.2 节的 PLLMUL 与分频位定义，还有第 3.1 节的 APB1 上限。
记录：待填的模板，笔者还没把调试器接上开发板读过它们这一对寄存器。
:::

## main.c：二十四行，每一行都有来路

底座咱们读过了，现在咱们把 main.c 整个搬出来。文件的正文连头带尾一共二十四行，咱们满打满算数过一遍，wc -l 数出来的也是它，编辑器里显示的二十五是因为末行没带换行符，咱们按 wc 的口径数：

```c
#include "stm32f1xx_hal.h"
#include "stm32f1xx_hal_gpio.h"
#include "stm32f1xx_hal_rcc.h"

void SystemClock_Config(void);

int main() {
  HAL_Init();
  SystemClock_Config();

  GPIO_InitTypeDef def;
  def.Mode = GPIO_MODE_OUTPUT_PP;
  def.Pin = GPIO_PIN_13;
  def.Speed = GPIO_SPEED_FREQ_LOW;
  def.Pull = GPIO_PULLDOWN;
  __HAL_RCC_GPIOC_CLK_ENABLE();
  HAL_GPIO_Init(GPIOC, &def);

  HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET);

  while (1) {
    HAL_Delay(1000);
    HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13);
  }
}
```

咱们逐行走。HAL_Init() 把 SysTick 排成了 1 毫秒一次的中断，后面 HAL_Delay 数秒靠的就是它，心跳表的逐个零件，留给异常与中断那一章[讲延时链条的那一页](../../04-exceptions/02-systick/02-from-hal-init-to-delay)。接着上场的 SystemClock_Config() 咱们刚读过，它把时钟从上电默认的 HSI 8 MHz 切到了 64 MHz。

然后是配置 PC13 的四行：推挽输出、13 号脚、低速。推挽输出的意思，您把它想成一个既能拉高也能拉低的开关，它自己两头都包了，不用外面的电阻帮它。那行 def.Pull = GPIO_PULLDOWN 咱们多看一眼的话，会发现它撒了谎。笔者翻过 HAL 的源码，stm32f1xx_hal_gpio.c 里的 GPIO_Init 只在输入模式的分支读 Pull 这个字段，咱们这是输出模式，这个值传了等于没传。咱们读工程代码时常会遇到写了却不生效的字段，能认出它们的就不会被带偏。

__HAL_RCC_GPIOC_CLK_ENABLE() 展开就是往 RCC 的 APB2 时钟使能寄存器写，把 GPIOC 对应的第四位 IOPCEN 设成了 1<RefLink id="4" preview="RM0008 Rev 21, 8.3.7：Bit 4 IOPCEN: IO port C clock enable" />。ST 的外设默认都睡着，时钟没开的话写它的寄存器等于白写。上电再说话的门道，内存站总线矩阵那一章讲时钟门控的那一页对着地址给咱们看过一遍，咱们可以回[那一页](../../03-memory/02-bus-matrix/05-clock-gating)再看一遍。HAL_GPIO_Init 照着结构体里的值改 GPIOC 的配置寄存器，PC13 从此就是一个输出脚了。

HAL_GPIO_WritePin 那一行把脚拉到了高电平。PC13 的板载灯是低电平点亮的，[认清这颗芯片与这块板的那一篇](../02-know-the-chip)里交代过这件事，所以咱们把这一行读作开局把灯拉灭，从已知的灭状态起跑。往后就是主循环了，咱们让它睡 1 秒、翻转一次，再睡再翻转地循环下去。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，看 PC13 的板载灯就行）。
要观察什么：烧录之后咱们看着板载灯数节奏。
预期现象：咱们应当看到灯头一秒是灭的，然后亮一秒灭一秒地循环，理由是开局那次写把脚拉高了，灯又是低电平点亮的，主循环每 1000 毫秒翻转一次的节奏。
手册依据：RM0008 Rev 21 第 9.2.5 节的 BSRR 位定义，写入由 HAL 的 HAL_GPIO_WritePin 代办。
记录：待填的模板，笔者还没烧进芯片验过这个节奏。
:::

## 把 WritePin 反汇编出来：手算过的偏移在真固件里现形

往 BSRR 写数的办法，咱们在[C 语言的硬件侧面那一章里写寄存器的那一页](../04-c-hardware-side/03-struct-pointer-and-registers)亲手写过，当时写的就是 `gpio->BSRR = 1u << (13u + 16u)` 这一行，偏移也是同一章拿 offsetof 手算过的，BSRR 落在 GPIO 结构体里是 0x10 的位置。现在咱们把真固件里的 HAL_GPIO_WritePin 反汇编出来，看看编译器把这套算术编成了什么样：

```console
$ arm-none-eabi-objdump -d build/STM32F1.elf | sed -n '/<HAL_GPIO_WritePin>:/,/^$/p'
080005b0 <HAL_GPIO_WritePin>:
 80005b0:	b902      	cbnz	r2, 80005b4 <HAL_GPIO_WritePin+0x4>
 80005b2:	0409      	lsls	r1, r1, #16
 80005b4:	6101      	str	r1, [r0, #16]
 80005b6:	4770      	bx	lr
```

咱们数下来一共是四条指令。头一条 cbnz 看的是传进来的引脚状态，置位的话它直接把引脚掩码写了下去，复位的话它就把要写的掩码用 lsls 左移 16 位再写。写低 16 位的效果是置位，写高 16 位就成了清零，[内存站拿调试器往 BSRR 写数点灯的那一页](../../03-memory/01-memory-map/05-gdb-poke-led)，已经把这个高低温位的分工给咱们交代过了。末尾写数的 str 指令里，偏移 16 正是 offsetof 算出来的 0x10，编译器把结构体的布局直接编进了指令。咱们前面在电脑上算过地址，这一回在真固件里见着了全貌。

BSRR 是只写的寄存器，读回来的数没有意义，所以 HAL 才用一条 str 一次写完，连读改写都省了。咱们把这两套凑在一起看，就是模板里全部的 GPIO 操作了，往后每章的示例工程换的只是脚位和模式，写数的门道始终是这一套。

到这里底座和应用咱们都读完了。下一页咱们离开代码，看模板怎么带您[复制起步](./05-copy-and-tools)，至于自检脚本和调试配置的配套，咱们到那一页一起验。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.1 System architecture"
    quotes="APB1 is limited to 36 MHz, APB2 operates at full speed (up to 72 MHz)"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3 Embedded Flash memory"
    quotes="2 wait states, if 48 MHz < SYSCLK ≤ 72 MHz"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="8.3.2 Clock configuration register (RCC_CFGR)"
    quotes="The PLL output frequency must not exceed 72 MHz || Bits 21:18 PLLMUL: PLL multiplication factor"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="8.3.7 APB2 peripheral clock enable register (RCC_APB2ENR)"
    quotes="Bit 4 IOPCEN: IO port C clock enable || 0: IO port C clock disabled, 1: IO port C clock enabled"
  />
</ReferenceCard>
