---
title: PLL 倍频与系统时钟切换
description: HSI 的 8 MHz 怎样变成模板工程里的 64 MHz，外部晶振乘九怎样到 72 MHz，换时钟源的那一刻正在跑的程序为什么不会断。
chapter: 5
order: 2
tags:
  - blue-pill
  - cortex-m3
  - clock
difficulty: intermediate
---

# PLL 倍频与系统时钟切换

[上一页](./01-clock-sources)咱们把 HSI 和 HSE 两个 8 MHz 的源头认完了，它们留下的问题在这一页里接着答。上电的时候，处理器跑在 8 MHz 的时钟上，咱们要弄清模板配置完为什么跑到了 64 MHz，Blue Pill 板标称的 72 MHz 走的是哪条路，还有配置写到一半的时候，CPU 还在原来的 8 MHz 上执行指令，咱们换时钟源会不会把它打断。倍频的事交给 PLL，切换的事交给 RCC 的换源逻辑，咱们拿 RM0008 的 7.2.3、7.2.6 和 7.3.2 三节，加上模板固件里 `SystemClock_Config` 的机器码，把两头对着看了一遍。

## PLL 是谁在倍频

PLL（锁相环）咱们可以当成一个自带的倍频器来用：您给它一个稳定的参考频率，它内部还有一个自己的振荡器，环路拽着它跑了起来，跑出来的频率恰好是输入的整数倍。RM0008 的 7.2.3 节说，片内的 PLL 用来倍频 HSI 的输出，或者倍频 HSE 晶振的输出，原文咱们放在文末参考卡里。两个候选输入都是上一页见过的，乘完就得到系统要的高速时钟。

7.2.3 节还给了两条硬性限制，咱们原样抄在这里。PLL 的配置必须在使能之前做完，要配的东西有两样，输入咱们在 HSI 除二和 HSE 里挑，倍数咱们选几都行，一旦使能了，这些参数就动不了，咱们要改只能关掉再开。同一节的最后一句跟 USB 有关，它说要用 USB 的话，PLL 就必须配成 48 或 72 MHz 的输出，因为 USBCLK 是从 PLL 这里分出来的。咱们这一页不碰 USB，可这个限制咱们得带着走，等真要用 USB 的时候咱们再回来翻它。

## 进 PLL 之前，HSI 要除一个二

咱们接着看选谁进 PLL 的开关，它是 RCC_CFGR 的 PLLSRC 位（bit 16）。7.3.2 节的定义咱们翻出来，PLLSRC 写成 0 的时候，选 HSI 振荡器除以 2 作 PLL 的输入时钟，写成 1 的时候，选的输入换成 HSE 振荡器。0 那一档的写法写的就是 HSI 除 2，芯片没有给 HSI 不分频直接进 PLL 的选项。手册没有写为什么要除，笔者的猜测是 PLL 内部的振荡器工作在比 8 MHz 高的频段上，所以硬件把 HSI 的入口固定接了一个除二，4 MHz 就是它进 PLL 的唯一入口。这个除二咱们关不掉，它是 HSI 路线里固定的一环。

HSE 的路上还多给一个选项，它的名字叫 PLLXTPRE（bit 17），它让外部晶振的频率再除一次 2 再进 PLL。咱们这一页的两套配置都用不到它，咱们知道有这个位就够了。

## 倍频系数与 72 MHz 的上限

倍几倍由 RCC_CFGR 的 PLLMUL 字段（bits 21:18）决定，7.3.2 节给它列了 16 个编码，咱们挑本页用得到的几个看：

| 编码 bits 21:18 | 含义 |
| --- | --- |
| 0000 | 输入 x 2 |
| 0111 | 输入 x 9 |
| 1110 | 输入 x 16 |
| 1111 | 输入 x 16 |

最后两行咱们值得多看一眼，手册在 1110 和 1111 的两行里都写着 x 16，16 就是这颗芯片能倍到的上限，编码多给了最高位，而倍数没有跟着涨。同一节的 Caution 写明了上限，PLL 的输出频率不得超过 72 MHz。72 这个数还出现在 7.2 节的时钟树概览里，那里写着 AHB 和 APB2 的上限是 72 MHz，APB1 的上限是 36 MHz，APB1 为什么另设一道上限，咱们到下一页配总线分频的时候细算。

## 就绪标志：PLL 锁定没有，硬件会告诉您

PLL 使能了还要等一会儿才输出稳定，这一段等待的时间里它还没锁定，时钟暂时是不能拿去用的。谁来报告就绪？RCC_CR 里的 PLLON（bit 24）和 PLLRDY（bit 25），7.3.1 节的定义是 PLLON 由软件置位来开 PLL，PLLRDY 的置位交给硬件，置了位就表示 PLL 已经锁定。咱们在上一页见过这个思路，HSI 上了电就绪，换别的振荡器咱们就得等它的就绪位，PLL 也是这么个路子，源头跟就绪位是一一配对的。HAL 的写法是使能以后轮询这个标志，等不到的时候它就超时返回，咱们读 `stm32f1xx_hal_rcc.c` 里 `HAL_RCC_OscConfig` 的正文，就能看到这个轮询的样子：

```c
        /* Enable the main PLL. */
        __HAL_RCC_PLL_ENABLE();

        /* Get Start Tick */
        tickstart = HAL_GetTick();

        /* Wait till PLL is ready */
        while (__HAL_RCC_GET_FLAG(RCC_FLAG_PLLRDY)  == RESET)
        {
          if ((HAL_GetTick() - tickstart) > PLL_TIMEOUT_VALUE)
          {
            return HAL_TIMEOUT;
          }
        }
```

## 模板的 64 MHz 是算出来的

咱们来看模板怎么配。`project/0_template/firmware/system.c` 里的 `SystemClock_Config` 开头这一段是振荡器部分：

```c
  RCC_OscInitTypeDef osc = {0};
  osc.OscillatorType = RCC_OSCILLATORTYPE_HSI;
  osc.HSIState = RCC_HSI_ON;
  osc.HSICalibrationValue = RCC_HSICALIBRATION_DEFAULT;
  osc.PLL.PLLState = RCC_PLL_ON;
  osc.PLL.PLLSource = RCC_PLLSOURCE_HSI_DIV2; /* 4MHz  */
  osc.PLL.PLLMUL = RCC_PLL_MUL16;             /* 64MHz */
  HAL_RCC_OscConfig(&osc);
```

算术用的还是上一页的两个数，8 MHz 除 2 得到的 4 MHz，乘上 16 就是模板的 64 MHz。模板挑 HSI 路线而不用外部晶振，笔者的理解是它要脱离具体的板子也能跑，因为 HSI 是芯片自带的，它在没有焊晶振的板上也能跑起来。代价是精度变粗了，HSI 出厂的标定是 8 MHz ± 1%，比晶振的精度差一截，代码里 `HSICalibrationValue` 那一行就是拿微调 HSITRIM 这个数的地方，出厂默认给的是 16，RM0008 里说它把 HSI 校到了 8 MHz ± 1%。咱们要走到 72 MHz 就得用晶振，这个咱们放到最后一节来讲。

## 机器码里的逐位对照

结构体里写的这些数，编译以后变成栈上的一串立即数。咱们用仓库自带的探测脚本把模板固件里的这个函数翻出来看，脚本咱们用的是 `.dsh/rewrite/tools/firmware_probe.sh`，它给固件跑 binutils 的工具，省去手敲交叉工具链的长路径：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SystemClock_Config
```

```output
08000174 <SystemClock_Config>:
 8000174:	e92d 4800 	stmdb	sp!, {fp, lr}
 8000178:	b090      	sub	sp, #64	@ 0x40
 800017a:	2220      	movs	r2, #32
 800017c:	2100      	movs	r1, #0
 800017e:	a807      	add	r0, sp, #28
 8000180:	f000 fce2 	bl	8000b48 <memset>
 8000184:	f04f 0b01 	mov.w	fp, #1
 8000188:	2102      	movs	r1, #2
 800018a:	f04f 0c10 	mov.w	ip, #16
 800018e:	f44f 1360 	mov.w	r3, #3670016	@ 0x380000
 8000192:	a806      	add	r0, sp, #24
 8000194:	e9cd bc0a 	strd	fp, ip, [sp, #40]	@ 0x28
 8000198:	9106      	str	r1, [sp, #24]
 800019a:	910d      	str	r1, [sp, #52]	@ 0x34
 800019c:	930f      	str	r3, [sp, #60]	@ 0x3c
 800019e:	f04f 0b0f 	mov.w	fp, #15
 80001a2:	f000 fa13 	bl	80005cc <HAL_RCC_OscConfig>
 80001a6:	2300      	movs	r3, #0
 80001a8:	f04f 0c02 	mov.w	ip, #2
 80001ac:	f44f 6280 	mov.w	r2, #1024	@ 0x400
 80001b0:	2102      	movs	r1, #2
 80001b2:	4668      	mov	r0, sp
 80001b4:	e9cd bc00 	strd	fp, ip, [sp]
 80001b8:	e9cd 2303 	strd	r2, r3, [sp, #12]
 80001bc:	9302      	str	r3, [sp, #8]
 80001be:	f000 fc23 	bl	8000a08 <HAL_RCC_ClockConfig>
 80001c2:	b010      	add	sp, #64	@ 0x40
 80001c4:	e8bd 8800 	ldmia.w	sp!, {fp, pc}
```

源码里每个字段的赋值都对应这里的一个立即数。两个结构体的字段顺序咱们分别在 `stm32f1xx_hal_rcc_ex.h` 和 `stm32f1xx_hal_rcc.h` 里核过，栈偏移和字段一一对上了：

| 机器码里的数 | 结构体字段 | 对应的寄存器位 |
| --- | --- | --- |
| 2 → [sp+24] | `OscillatorType = RCC_OSCILLATORTYPE_HSI` | 告诉 HAL 要配 HSI |
| 1 → [sp+40] | `HSIState = RCC_HSI_ON` | RCC_CR bit 0 HSION |
| 16 → [sp+44] | `HSICalibrationValue = 0x10` | RCC_CR 的 HSITRIM，默认 16 |
| 2 → [sp+52] | `PLL.PLLState = RCC_PLL_ON` | RCC_CR bit 24 PLLON |
| 0 → [sp+56] | `PLL.PLLSource = RCC_PLLSOURCE_HSI_DIV2` | RCC_CFGR bit 16 PLLSRC = 0 |
| 0x380000 → [sp+60] | `PLL.PLLMUL = RCC_PLL_MUL16` | RCC_CFGR bits 21:18 = 1110 |
| 0xF → [sp] | `ClockType` | SYSCLK、HCLK、PCLK1、PCLK2 四样都配 |
| 2 → [sp+4] | `SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK` | RCC_CFGR bits 1:0 SW = 10 |
| 0 → [sp+8] | `AHBCLKDivider = RCC_SYSCLK_DIV1` | RCC_CFGR bits 7:4 HPRE = 0xxx |
| 0x400 → [sp+12] | `APB1CLKDivider = RCC_HCLK_DIV2` | RCC_CFGR bits 10:8 PPRE1 = 100 |
| 0 → [sp+16] | `APB2CLKDivider = RCC_HCLK_DIV1` | RCC_CFGR bits 13:11 PPRE2 = 0xx |

0x380000 这个数咱们拿 CMSIS 头文件核过，`stm32f103xb.h` 里 `RCC_CFGR_PLLMULL16` 的宏值就是 `0x00380000`，正好是 PLLMUL 字段的 1110。真正碰寄存器的是 HAL，`stm32f1xx_hal_rcc.h` 里的宏 `__HAL_RCC_PLL_CONFIG` 一行就把输入选择和倍数一起写进 RCC_CFGR：

```c
#define __HAL_RCC_PLL_CONFIG(__RCC_PLLSOURCE__, __PLLMUL__)\
          MODIFY_REG(RCC->CFGR, (RCC_CFGR_PLLSRC | RCC_CFGR_PLLMULL),((__RCC_PLLSOURCE__) | (__PLLMUL__)) )
```

写进去的值咱们拿 python3 算了一遍，脚本咱们放在 `.dsh/rewrite/scratch/02-pll-and-sysclk/clkcalc.py`，两套配置咱们一起算：

```bash
python3 .dsh/rewrite/scratch/02-pll-and-sysclk/clkcalc.py
```

```output
模板: HSI 8MHz /2 = 4.0 MHz, x16 = 64.0 MHz
72MHz: HSE 8MHz /1 = 8.0 MHz, x9 = 72.0 MHz
模板 RCC_CFGR(配置阶段)  = 0x00380002, PLLMUL 字段 bits21:18 = 1110
72MHz RCC_CFGR(配置阶段) = 0x001D0002, PLLMUL 字段 bits21:18 = 0111
切换完成后 RCC_CFGR 的 SWS(bits3:2) 读回 = 10 (10: PLL 作系统时钟)
模板完成时 RCC_CFGR = 0x00380402
SYSCLK 24 MHz -> 等待周期 0
SYSCLK 48 MHz -> 等待周期 1
SYSCLK 64 MHz -> 等待周期 2
SYSCLK 72 MHz -> 等待周期 2
SYSCLK 72 MHz -> 等待周期 2
```

0x00380002 这个值咱们逐位拆给您看，bit 16 上的 0 选的是 HSI 除 2，bits 21:18 上的 1110 乘的是 16，bits 1:0 上的 10 是写给切换那一步的，真正的切换发生在后面那个函数里。bits 1:0 上的 SW 是 `HAL_RCC_ClockConfig` 写的，它写完了以后，寄存器里就成了 0x00380402，中间多出来的 0x400 就是 APB1 的二分频。

```mermaid
flowchart LR
    HSI["HSI 8 MHz"] -->|"/2 固定，PLLSRC=0"| A["4 MHz"]
    HSE["HSE 8 MHz 晶振"] -->|"不分频，PLLSRC=1"| B["8 MHz"]
    A -->|"PLLMUL=1110 ×16"| C["64 MHz"]
    B -->|"PLLMUL=0111 ×9"| D["72 MHz"]
    C --> E["SW=10 切换 → SYSCLK"]
    D --> E
```

咱们看图里的两条路，它们在 SW 开关那里汇合到了一起，差别只在中间乘了几个数。

## 切换的时候，程序会不会断

咱们的答案是程序不会断，这一点手册写得比咱们想象的还体贴。RM0008 的 7.2.6 节讲系统时钟选择，要点咱们翻出来是这样。复位之后的一刻，HSI 被硬件选作了系统时钟，一个时钟源正在被直接或经 PLL 使用的时候，软件是停不掉它的。换源只在目标时钟就绪的时候发生，咱们选的目标要是还没就绪，切换就推迟到它就绪的那一刻。RCC_CR 的状态位告诉软件哪个源就绪了，也告诉它当前用的是哪个。原文咱们抄在文末参考卡第 2 条里。

咱们把这段翻译成操作视角。复位以后的 HSI 在跑，软件把 SW 写成了 10，意思是咱们请求切到 PLL。这一写是不会立即生效的，硬件要看的下一个是 PLLRDY，它还没锁定的时候，CPU 就还在用原来的 HSI 执行指令，锁定了才真正切过去，中间的一条指令都没有停。正在供时钟的源头想停也停不掉，7.2.6 里第一句说的就是这个。切换完成了没有，软件怎么知道的呢？RCC_CFGR 的 SWS（bits 3:2）是状态位，咱们读回 10 就知道 PLL 已经是系统时钟了，HAL 的 `HAL_RCC_ClockConfig` 里就是拿 SWS 做的轮询：

```c
    __HAL_RCC_SYSCLK_CONFIG(RCC_ClkInitStruct->SYSCLKSource);

    /* Get Start Tick */
    tickstart = HAL_GetTick();

    while (__HAL_RCC_GET_SYSCLK_SOURCE() != (RCC_ClkInitStruct->SYSCLKSource << RCC_CFGR_SWS_Pos))
    {
      /* 超时返回 HAL_TIMEOUT，此处从略 */
    }
```

不过有一件事硬件不会替咱们做，Flash 的等待周期要软件自己赶在切换之前调好。Flash 的速度比处理器慢，频率越高它要的等待越多，RM0008 的 3.3.3 节里给了对照，SYSCLK 不超过 24 MHz 的时候是 0 个等待周期，24 到 48 MHz 的时候加到 1 个，48 到 72 MHz 的时候加到 2 个。

::: warning
顺序反了会跑飞。咱们要是把顺序写反了，Flash 的等待周期还没调好就把时钟切到了 64 MHz，Flash 却还停在 0 等待周期的档位上，CPU 取回来的指令 Flash 供不出来，板子跑的就不是咱们写的程序了。`HAL_RCC_ClockConfig` 的源码里有一条注释写着 Increasing the number of wait states because of higher CPU frequency，升等待周期的代码在切换之前执行，降的时候反过来放在切换之后，咱们照这个顺序写就好。
:::

模板传的 `FLASH_LATENCY_2` 就是两周期这一档，它落到 Flash 的 ACR 寄存器。宏的出身咱们在 `stm32f1xx_hal_flash.h` 里核过，`FLASH_LATENCY_2` 对应的就是 `FLASH_ACR_LATENCY_1`，即 LATENCY 字段的 0b010。

切换完成了以后，这个函数还有两件收尾的事要做，它把全局变量 `SystemCoreClock` 更新成新的 64 MHz，接着把 SysTick 的重装值按新频率重算，用的是再调一次 `HAL_InitTick` 的办法。为什么要重起一次拍，节拍那一页已经走过一遍了，您可以从[一次节拍的全程](../../04-exceptions/02-systick/02-from-hal-init-to-delay)接着看。

还有一处细节咱们记一下，7.3.2 节说的是，切换的那段时间里，对 RCC_CFGR 的访问会被插进 1 到 2 个等待周期。连寄存器访问的这点毛刺硬件都安排好了，软件拿到的始终是确定的行为。

## 72 MHz 要怎么配

把振荡器那几行换成晶振的路线，其余咱们不动：

```c
  RCC_OscInitTypeDef osc = {0};
  osc.OscillatorType = RCC_OSCILLATORTYPE_HSE;
  osc.HSEState = RCC_HSE_ON;
  osc.PLL.PLLState = RCC_PLL_ON;
  osc.PLL.PLLSource = RCC_PLLSOURCE_HSE;   /* 8 MHz 不分频进 PLL */
  osc.PLL.PLLMUL = RCC_PLL_MUL9;           /* 72 MHz */
  HAL_RCC_OscConfig(&osc);
```

HSE 用的是 Blue Pill 板上那颗 8 MHz 的晶振，PLLSRC 咱们写 1，让它不分频地直接进 PLL，乘上 9 得到的就是 72 MHz。python 输出的第二行走的就是 HSE 路线，它写进 RCC_CFGR 的配置值是 0x001D0002，跟模板的 0x00380002 只差倍数字段和输入选择的取值。总线部分咱们照旧，AHB 的分频咱们不动，APB1 除 2 得到的是 36 MHz，APB2 拿到全部的 72 MHz，Flash 的等待周期还是 2，因为 72 MHz 也在两周期那一档的范围里。晶振路线多出来的好处是精度，HSI 的 ± 1% 换到 72 MHz 上就是 ±720 kHz 的摆动，串口波特率这类对频率敏感的外设感受得到。换上晶振了以后，准头跟着晶振自己的频率偏差规格走，挑的时候拿规格上的数跟这 ±720 kHz 对一对，咱们就知道值不值。讲精确节拍的工程走晶振，讲移植省事的模板走 HSI，它们各有各的用处。

回头咱们补一句 USB 的限制，7.2.3 节要求 PLL 的输出是 48 或 72 MHz 才能供 USBCLK，48 MHz 是从 72 分出来的，经的是 RCC_CFGR 的 USBPRE 位。模板的配置里没有 USB，这几个位咱们就不展开了，真用到的时候您翻 RM0008 的 7.2.3 节，原文咱们抄在文末参考卡第 1 条里。

## 在真板上验证切没切完

SWS 读回 10 是手册定义加实算推出来的，板上什么样咱们还没看过，所以咱们留一个记录位：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：`SystemClock_Config` 跑完之后，咱们读地址 0x40021004 的 RCC_CFGR，再读地址 0x40021000 的 RCC_CR。
预期现象：咱们读 RCC_CFGR 应当看到 bits 3:2 给出 10，bits 21:18 给出的是 1110，理由是 SWS 的定义加实算的 0x00380402。
手册依据：RM0008 Rev 21 的 7.3.2 节 SWS、PLLMUL 位定义，加 7.3.1 节的 PLLRDY 位定义。
记录：待填的模板，咱们还没在板上验证过。
:::

下一页咱们接着算总线，要算的是 SYSCLK 定下来以后，AHB、APB1、APB2 各自的频率怎么得出，还有定时器那个 x2 的倍频位为什么存在。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.3 PLL"
    quotes="The internal PLL can be used to multiply the HSI RC output or HSE crystal output clock frequency. || The PLL configuration ... must be done before enabling the PLL. Once the PLL enabled, these parameters cannot be changed. || If the USB interface is used in the application, the PLL must be programmed to output 48 or 72 MHz."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.6 System clock (SYSCLK) selection"
    quotes="After a system reset, the HSI oscillator is selected as system clock. When a clock source is used directly or through the PLL as system clock, it is not possible to stop it. || A switch from one clock source to another occurs only if the target clock source is ready (clock stable after startup delay or PLL locked)."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.2 Clock configuration register (RCC_CFGR)"
    quotes="Bit 16 PLLSRC: 0: HSI oscillator clock / 2 selected as PLL input clock, 1: HSE oscillator clock selected as PLL input clock || Bits 21:18 PLLMUL: Caution: The PLL output frequency must not exceed 72 MHz. || Bits 3:2 SWS: 10: PLL used as system clock || 1 or 2 wait states inserted only if the access occurs during clock source switch."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3 Embedded Flash memory"
    quotes="0 wait states, if 0 < SYSCLK ≤ 24 MHz || 2 wait states, if 48 MHz < SYSCLK ≤ 72 MHz"
  />
</ReferenceCard>
