---
title: 代码走读导览：main.c 的每一行在主线哪几页讲
description: 把 main.c 从上到下做的四件事一段点清，再把每一块的逐行讲解送到主线黄金模板一章与 C 语言硬件侧面一章对应的页面，最后给您一条在这条 Windows 线上动手对代码的路子。
chapter: 1
order: 3
tags:
  - toolchain
  - windows
difficulty: beginner
---

# 代码走读导览：main.c 的每一行在主线哪几页讲

上一页[工程骨架导览](./02-project-structure)把 `project/0_template` 的四层地图给您画完了，地图的收尾指到了 `main.c`。这一页咱们只干两件事：把 main.c 从上到下做的那几件事用一段话点清楚，再把每一块的细节送到主线对应的页面去。逐行走读的活主线已经干完了，咱们这一页不把那二十四行重讲一遍，咱们给您当向导。

## main.c 从上到下做的四件事

您打开 main.c，咱们数下来正文连头带尾一共二十四行。咱们把这二十四行读成四步，骨架是这样的：

```c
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

第一步轮到的是 `HAL_Init()`，它替咱们把 HAL 库（ST 给外设写的官方驱动库）本身立起来，顺带把 SysTick（Cortex-M3 内核里的一个倒计数定时器）配置成每 1 毫秒触发一次中断，往后咱们用 HAL_Delay 数秒，靠的就是它打出的节拍。第二步轮到的是 `SystemClock_Config()`，它的正文住在 `firmware/system.c` 里，它把系统时钟从上电默认的 8 MHz 配到 64 MHz。第三步是配置 PC13 的那七行，咱们要做的顺序是开出 GPIOC 的时钟，接着咱们填好 `GPIO_InitTypeDef` 结构体，末了咱们让 `HAL_GPIO_Init` 把配置写进寄存器，PC13 从此就算配成了输出脚。第四步咱们进 `while (1)` 死循环，咱们让程序睡满 1 秒就翻转一次 PC13，板载灯就这样一秒一闪地亮下去。

咱们上面点的每一步，主线黄金模板一章的[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页已经替咱们逐行走读过了。您到那一页能看到完整二十四行的清单和每一行的分工，连 `HAL_GPIO_WritePin` 的反汇编都对上了号。您读完那一页回来，本线剩下的活就是把固件真编出来、烧进板子看灯，那是[编译与烧录](./04-build-and-flash)要带您做的。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，看 PC13 的板载灯就行）。
要观察什么：烧录之后咱们盯着板载灯数节奏，咱们再把 RCC 的时钟配置寄存器读一遍。
预期现象：咱们应当看到灯头一秒是灭的，然后亮一秒灭一秒地循环，理由是主线公共底座那一页给过的配置清单。
手册依据：咱们引的是 RM0008，ST 给 STM32F103 写的参考手册，查 BSRR 的位定义翻到 Rev 21 的第 9.2.5 节、查 PLLMUL 翻到第 8.3.2 节，咱们写的数由 HAL 代办。
记录：待填的模板，笔者在 Windows 原生线上还没把固件烧进板子验过这一段。
:::

## 每一块的细节在主线哪一页

咱们把四步分开看，一步一步送到讲它们的页面去，您在哪一块卡住了，咱们就陪您翻到对应的那一页。

```mermaid
flowchart LR
    A["HAL_Init()"] -->|"SysTick 节拍"| P1["公共底座与 main.c"]
    B["SystemClock_Config()"] -->|"64 MHz 怎么配"| P1
    C["配 PC13 的七行"] -->|"开时钟再配引脚"| P2["时钟使能的前置性"]
    C -->|"Pull 字段不生效"| P1
    D["while(1) 点灯循环"] -->|"低电平点亮"| P3["认清这颗芯片"]
```

配 PC13 的那七行，是您以后配任何 HAL 外设都会反复用的套路：咱们开出时钟，然后咱们把配置结构体填好，末了咱们调 `HAL_xxx_Init`，往后您配 GPIO、配串口、配定时器，走的都是同一个路子。这个顺序为什么不能反？因为这颗芯片为了省电把外设的时钟默认全关着，时钟没开的时候，您往寄存器里写的数是不生效的。根子摸清了，咱们就不会在灯不亮的时候怀疑错方向。这件事内存站总线矩阵的[时钟使能的前置性](../../03-memory/02-bus-matrix/05-clock-gating)那一页，是咱们对着地址看过一遍的，那一页用的是真固件的 objdump 反汇编和 micro-forge 模拟器的读写窗口，您有空就把窗口里开门跟敲门那几笔读写的顺序亲手跟一遍。七行里每一行的细节，包括 `def.Pull = GPIO_PULLDOWN` 那行为什么写了却不生效，主线[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页里都给咱们讲过了。

板载灯的事咱们还没交代。Blue Pill 板载的 LED 接在 PC13 上，而且是低电平点亮的，来路在主线序章的[认清这颗芯片与这块板](../../00-foundations/02-know-the-chip)那一篇里交代过。所以代码里 `HAL_GPIO_WritePin` 写的是 SET（高电平），开局那一刻灯是灭的，咱们把它读成从已知的灭状态起跑。您哪天拿了网上输出高电平点亮的代码，灯死活不亮的时候，您就想起低电平点亮这件事，再去查 GPIOC 的时钟开了没有，排查就有起头了。

这些行为什么长成 C 的这个样子，咱们也给您把路指好，答案住在主线序章的 C 语言硬件侧面一章里，咱们给您分到了五页上去。`GPIO_InitTypeDef` 的字段为什么用定宽类型，您到[宽度不能靠猜](../../00-foundations/04-c-hardware-side/01-fixed-width-integers)里找。`__HAL_RCC_GPIOC_CLK_ENABLE()` 展开是哪一种位操作的问题，咱们在[跟单个位打交道](../../00-foundations/04-c-hardware-side/02-bit-operations)那页能找到答案。`HAL_GPIO_Init(GPIOC, &def)` 传的为什么是指针，咱们在[把一排寄存器装进一个名字](../../00-foundations/04-c-hardware-side/03-struct-pointer-and-registers)里学过。`HAL_Delay` 里那个能等到时间过去的变量凭什么没被优化掉，[volatile 那一页](../../00-foundations/04-c-hardware-side/04-volatile)救的就是它。硬件凭什么能喊到 `SysTick_Handler`，靠的是[函数指针](../../00-foundations/04-c-hardware-side/05-function-pointers)里讲的函数指针表。

这副四步的骨架还有个复用的用处，咱们顺手教给您。您以后打开任何一个 HAL 裸机工程的 main，不管它点的是哪颗灯，架子上摆的都是同一样的四步，咱们教您按四步去找：找库的初始化，找时钟的配置，找外设的初始化，找主循环里的活。您把四步认出来了，陌生的工程就有了读的头绪，细节您再按本页给的页面对着去查就完了。

读的顺序咱们也给您排一条顺路。您头一回读的话，咱们建议您从主线黄金模板一章的[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页整页读起，读完您再回到本页把每一块送到对应页面的目录小节，哪一块您想吃得更深，您就顺着链接跳到 C 语言硬件侧面一章对应的页面去。这样走的好处是您把每一行的来路在主线听全了，跳出去查的时候，您手里已经有上下文，不会查到一半就忘了自己在读哪一行。要省事的话，您也可以按老法子来，把咱们这一页当成一张目录使，您跳到主线的那一页把二十四行走完，回头您再翻回本页列页面的地方。

还有两件小事咱们顺手安顿。HAL 库的模块开关住在 `firmware/stm32f1xx_hal_conf.h`，咱们想给 Flash 瘦身的时候，就去它里面注释掉用不到的模块，开关的位置在[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页。另外您要知道，大多数 HAL 函数的返回值是一个 `HAL_StatusTypeDef`，它的取值是 `HAL_OK`、`HAL_ERROR`、`HAL_BUSY`、`HAL_TIMEOUT` 这几种，模板里图省事没检查它的返回值。笔者给您的建议是，哪天您从模板起新工程，至少给 `HAL_RCC_OscConfig` 这类关键调用补上返回值的检查，失败了咱们就跳进 `Error_Handler()` 的死循环，出了问题程序停在已知的地方，比带着错配置跑飞的程序要好找得多。

## 在这条 Windows 线上动手对一遍

上面的活主线都替咱们干完了，本线给您留的是动手对代码的路子。您把[把工具备齐](./01-environment-setup)那一页装好的 VS Code 打开，您在资源管理器里点开 `project/0_template/main.c`，您按住 Ctrl 点 `HAL_GPIO_Init` 这样的名字，编辑器就会跳进 `third_party/STM32CubeF1` 子模块里的函数定义。万一您跳不过去，多半是子模块还没取全的缘故，您回到上一页把 `git submodule status` 的核对补做一遍再试。

主线[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main)那一页贴出的反汇编命令，您在本线也能跑，objdump 就在您装好的 ARM GCC 里，参数跟页面上贴的一致，咱们跑出来的地址应当对得上号。咱们看着页面读、对着真工具跑，这一页的向导活就算干完了。这四步里还有一处值得您多看一眼的写法，咱们点一下。主循环里的 `HAL_Delay(1000)` 是一种阻塞的等待，CPU 停在这一行原地数节拍，数满了才往下走去翻转引脚，模板这么写图省事，咱们借它认一认阻塞等待长什么样就行。您以后想让程序一边点灯一边干别的活，靠的就是让中断在后台替咱们干活，这个差别咱们这里只给您点出来。异常与中断的完整讲法咱们给您留在[异常与中断](../../04-exceptions/index)站导览页，您顺着链接过去就能接着读。把固件真编出来烧进板子的操作，咱们到[编译与烧录](./04-build-and-flash)那一页接着做。
