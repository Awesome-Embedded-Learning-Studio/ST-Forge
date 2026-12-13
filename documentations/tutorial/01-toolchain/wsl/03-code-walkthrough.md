---
title: 代码走读导览：main.c 的每一行在主线哪几页讲
description: 把黄金模板的 main.c 从上到下过一遍，点清它从头到尾做了哪几件事，再把每一段送到主线黄金模板一章与 C 语言硬件侧面一章讲它的那一页，最后给出 WSL 线里确认行数、打开文件的两个小操作。
chapter: 1
order: 3
tags:
  - toolchain
  - wsl
difficulty: beginner
---

# 代码走读导览：main.c 的每一行在主线哪几页讲

上一页咱们把模板骨架分了四层，您动笔的应用层眼下只有 `main.c` 一份文件。笔者在这一页带您把它从上到下过一遍，咱们数下来它整篇就做那么几件事，每件事咱们都指到主线讲它的那一页。逐行的细节咱们不在 WSL 线里重复，因为主线已经讲全了，您照着这里的指路翻过去就行。

## main.c 从上到下做了几件事

咱们把整个文件摆在眼前，咱们连头带尾数出来的行数是二十四：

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

咱们从头到尾读下来，这个文件干的是四件事。文件开头那几行算文件头的声明：头三行（第 1 到 3 行）的 `#include` 把 HAL 的头文件请进来，空一行之后的第五行原型声明告诉编译器 `SystemClock_Config` 的定义在别的文件里。进入 `main` 之后的两行是备料：`HAL_Init()` 把 HAL 库的内部状态备好，`SystemClock_Config()` 把系统时钟从上电默认的 8 MHz 配到 64 MHz。这两行备料咱们数完，接下来是配置那一块：往 `GPIO_InitTypeDef` 结构体里填 `PC13` 这个脚要怎么干活，接着开 GPIOC 的时钟，再让 `HAL_GPIO_Init` 替咱们把配置写进寄存器，末了让 `HAL_GPIO_WritePin` 把脚拉到高电平，因为板载灯是低电平点亮的，所以开局那一下其实是把灯拉灭。轮到最后的 `while (1)`，咱们让它睡一千毫秒、翻转一次电平，灯就一秒一亮、一秒一灭地转下去。

往后您看任何一份别的 HAL 模板，骨架还是咱们在 `main` 函数里数过的备料、配置、死循环三段，文件头的声明归模板自己带，变的只是您配哪个外设、配成什么样而已。

有一处您顺着文件找会扑空，咱们提前给您指出来：`SystemClock_Config` 的定义不在 `main.c` 里，咱们在 `firmware/system.c` 里才找得到它，`main.c` 头部那行原型声明就是为这件事服务的。您要是想知道它配出来的时钟清单长什么样，主线讲公共底座的那一页把 `system.c` 整个搬出来给咱们讲过，咱们把它链在[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)这里，咱们翻过去就能看到 `HAL_RCC_OscConfig` 与 `HAL_RCC_ClockConfig` 两大段。这也是 HAL 工程的常态，应用的骨架归您动笔的文件，底座的实现归 `firmware/`，两边靠声明与定义接起来：`main.c` 头部的原型声明，编译器拿它去匹配 `system.c` 里的定义。

## 每一段归主线哪几页讲

咱们要翻的主线页面分两处，咱们一处一处交代。讲模板的那一章，咱们链在[黄金模板](../../00-foundations/05-golden-template/index)这里。讲 C 语言的那一章，咱们链在[C 语言的硬件侧面](../../00-foundations/04-c-hardware-side/index)这里。下面咱们按文件从上到下的顺序，把每一段送到它该去的那一页。

头三行 `#include` 咱们读作把头文件请进门，那行原型声明咱们也归到文件分工这件事上：九个文件里哪些归您动、哪些是地基，[工程里哪些文件归咱们动，哪些是地基](../../00-foundations/05-golden-template/01-files-and-roles)那一页给您清点过一遍。您想知道 `SystemClock_Config` 为什么只声明不定义，咱们告诉您答案就在文件分工里，因为它的定义住在 `system.c`。

`HAL_Init()` 咱们已经认过，`SystemClock_Config()` 咱们也在上一段数过，这两行备料咱们一起送到[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页。64 MHz 这个数是怎么算出来的，那一页对着 `system.c` 的清单给咱们算过：片内的 HSI 振荡器是 8 MHz，咱们把它二分频送进锁相环，乘十六出来的就是 64 MHz。APB1 为什么必须二分频到 32 MHz，Flash 为什么要在这一档主频插两个等待周期，那一页也都替您问了手册。WSL 线里咱们认下 64 这个数就够用，咱们别把它记成 72。

中间那块配置咱们摊开看：`def` 那一行和 `HAL_GPIO_Init(GPIOC, &def)` 那一行写成现在这个样子，咱们能追到结构体与指针这个根上。一个 GPIO 端口咱们读作排成一排的七个寄存器，C 语言拿结构体把咱们要动的寄存器描出来，咱们再拿指针转到固定地址上，`GPIOC->BSRR` 这样的代码才能落到真实的地址。这一套咱们在[结构体指针：把一排寄存器装进一个名字](../../00-foundations/04-c-hardware-side/03-struct-pointer-and-registers)那一页练过。寄存器操作为什么用定宽类型而不用 `int`，[宽度不能靠猜](../../00-foundations/04-c-hardware-side/01-fixed-width-integers)那一页从本机真跑的输出给您讲起。

`def.Pull = GPIO_PULLDOWN` 这一行值得您多看一眼，因为它在输出模式下其实不起作用，笔者翻过 HAL 的源码核对过，`GPIO_Init` 只在输入模式的分支读这个字段。写了却不生效的字段咱们怎么认出来，[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页给您正面讲过。

`__HAL_RCC_GPIOC_CLK_ENABLE()` 这一行干的是开时钟。ST 的外设默认都睡着，时钟没开的话您写寄存器等于白写，咱们见过的新手点灯失败多半栽在这里。这一行展开后写的哪个寄存器哪一位，[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页对着手册给咱们指过。咱们想看时钟门控这个机制本身，内存站的[总线矩阵一章里讲时钟门控的那一页](../../03-memory/02-bus-matrix/05-clock-gating)对着地址给咱们演示过一遍。

`HAL_GPIO_WritePin` 那一行咱们读过了，主循环里的 `HAL_GPIO_TogglePin` 一起算上，咱们读到底都是往 BSRR 这个寄存器写数。主线那一页把 `HAL_GPIO_WritePin` 反汇编了出来，四条指令跟咱们在 C 语言硬件侧面手算过的偏移逐位对上，您翻到[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)的后半篇就能看到。单个位怎么置、怎么清、怎么翻转，[跟单个位打交道](../../00-foundations/04-c-hardware-side/02-bit-operations)那一页有本机真跑的输出给您对照。

灯为什么低电平点亮，来路咱们在[认清这颗芯片与这块板](../../00-foundations/02-know-the-chip)那一页交代过：灯的正极接的是 3.3 V，咱们把负极经限流电阻接到 PC13，咱们把脚拉低电流才有通路。所以开局那句 `GPIO_PIN_SET` 拉高电平，咱们读作把灯拉灭。您要是照搬网上写着输出高电平点亮的代码，咱们可以预计这盏灯纹丝不动。

`HAL_Delay(1000)` 睡的这一千毫秒，靠的是 SysTick 这个每毫秒被硬件喊一次的中断，没人调用它的 `SysTick_Handler` 怎么被喊到，[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页把分工给咱们记过。中断这套机制的正面讲解，咱们放到[异常模型：处理器怎样被打断又怎样接回来](../../04-exceptions/01-exception-model/index)这一章，从它的第一页慢慢看起就行。

## 本线特有的两个小操作

逐行的讲解主线都包了，WSL 线里咱们还剩两件顺手的事可做，头一件咱们验行数。主线按 `wc -l` 的口径数出二十四行，您在自己机器上一跑就对上了，下面的命令笔者真跑过：

```bash
wc -l project/0_template/main.c
```

```output
24 project/0_template/main.c
```

您要是看到编辑器里显示二十五行，您别慌，那是末行没带换行符的显示差异，主线按 `wc` 的口径数，咱们跟主线保持一致就好。第二件事咱们把文件打开摆在旁边，后面咱们编译烧录、下调试断点，咱们都对着 `main.c` 干活：

```bash
code project/0_template/main.c
```

`code` 是[装环境那一页](./01-environment-setup)给您配好的命令，咱们敲下去它就把文件在 VS Code 里打开，WSL 这边的文件由远端窗口接管。您要是乐意，顺手把 `SystemClock_Config` 在 `firmware/system.c` 里的定义也搜出来摆着，[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)讲的时钟清单就在那个函数里。

这几页的阅读顺序咱们也替您排好了。您要是想按代码出现的顺序读，咱们建议您从 C 语言硬件侧面的定宽类型与位操作读起，咱们接着读结构体指针那一页，最后进黄金模板一章的[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)收整个文件的逐行讲解，咱们排的顺序跟 `main.c` 从上到下的行文是对齐的。您要是赶时间，您只读公共底座那一页也能把模板跑起来，深层的写法留给您回头补。

这一页咱们只指路，咱们不动手编译。下一页[编译与烧录](./04-build-and-flash)带您在 WSL 里把模板真编出来、写进板子，到那一页咱们把固件烧进去，板载灯就要按咱们这页讲的节奏闪了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们看 PC13 的板载灯就行）。
要观察什么：固件烧进去之后，咱们对着这一页数过的四件事，看灯的节奏对不对得上。
预期现象：咱们应当看到灯头一秒是灭的，然后亮一秒、灭一秒地循环，因为开局那次写把脚拉高了，这盏灯又是低电平点亮的，咱们数的主循环翻转节奏是每 1000 毫秒一次。
手册依据：RM0008 Rev 21 第 9.2.5 节的 BSRR 位定义，咱们说的 RM0008 是 ST 的 STM32F103 参考手册，写入由 HAL 的 HAL_GPIO_WritePin 替咱们代办，接法的来路记在认清这颗芯片与这块板那一页的实验记录里。
记录：待填的模板，笔者还没在 WSL 线里烧录验证过，烧录与验收的操作归下一页。
:::
