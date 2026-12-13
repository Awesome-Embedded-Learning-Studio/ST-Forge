---
title: "AHB、APB 与定时器倍频"
description: "SYSCLK 之后的三道预分频器：HCLK、PCLK1、PCLK2 各跑多快，定时器时钟为什么会加倍，模板的分频系数在反汇编里逐位核对"
chapter: 5
order: 3
tags:
  - blue-pill
  - cortex-m3
  - clock
difficulty: intermediate
---

[上一页](./02-pll-and-sysclk)咱们把 PLL 拧到了 64 MHz，SYSCLK 就改由 PLL 供了数。可是您要接着问，手头的外设是不是也跟着跑 64，答案就不在 SYSCLK 一个名字里了：GPIO 走的是 APB2，USART2 和 TIM2 走的是 APB1，内核跟内存走的是 AHB，咱们得把三条路各自的钟挨个算清。这一页答的就是您的问题。答案其实一句话就能给，内核跑的是 64 MHz，APB1 那侧的外设钟只有 32 MHz，可接在那儿的定时器又被硬件翻回了 64 MHz。翻回的机关在哪，咱们往下走。

## 一棵树上三个分岔口

[上一页](./02-pll-and-sysclk)的时钟树图画到 SYSCLK 就收了笔，SYSCLK 后面跟着的三道预分频器（prescaler，指的是把进来的钟按整数倍除慢的分频器），咱们这一页就把它们挨个认一遍。翻开 RM0008（ST 给 STM32F10x 系列写的参考手册），照 7.2 节把这段骨架念给您：AHB 跟 APB2 的上限是 72 MHz，APB1 的上限是 36 MHz<RefLink id="1" preview="RM0008 Rev 21, 7.2 Clocks" />。手册在 7.2 节还交代了一句，说上限是给整个系列写的，具体到咱们手头的 F103，数据手册把 72 MHz 这个数接住了。

三道预分频器各有各的名字，输出的钟也各有各的名字，咱们把链摆成表给您看：

| 预分频器 | 输入 | 输出 | 上限 |
| --- | --- | --- | --- |
| AHB 预分频 | SYSCLK | HCLK（AHB 时钟） | 72 MHz |
| APB1 预分频 | HCLK | PCLK1（APB1 时钟） | 36 MHz |
| APB2 预分频 | HCLK | PCLK2（APB2 时钟） | 72 MHz |

HCLK 供的是内核、Flash、SRAM 和 DMA 这一路，APB1 跟 APB2 是各经一座桥挂在 AHB 上的，桥两头的钟同步，咱们在 7.2 节的图里能找到全部去向<RefLink id="1" />。APB1 为什么压到 36，咱们把手册翻了个遍，它没给电路层面的理由，能核到的事实是桥和挂上去的外设就按该上限设计，数据手册的电气参数表也照 36 MHz 给 APB1 的外设标时序。您把分界记成一句话就够用，72 MHz 的上限到 APB1 为止，APB2 不在它管的范围里。

## RCC_CFGR 里的三个位段

三道分频系数住的地方，咱们翻开 RM0008 的 7.3.2 节就找到了：同一个寄存器 RCC_CFGR 全装着。位 7 到 4 是管 AHB 的 HPRE，咱们从 0000 数到 1111，对应的是不分频、÷2、÷4 一直排到 ÷512。位 10 到 8 是管 APB1 的 PPRE1。位 13 到 11 是管 APB2 的 PPRE2<RefLink id="2" preview="RM0008 Rev 21, 7.3.2 Clock configuration register (RCC_CFGR)" />。APB 两段的编码是同一套，咱们给您归纳成两句，开头是 0 的就不分频，开头是 1 的再看后两位，100、101、110、111 对应的是 ÷2、÷4、÷8、÷16。编码有个容易看岔的地方咱们得提醒，开头三位是 0 的时候，后两位是没人读的，写 000 是行的，写 001 也是行的，HAL 选的是 000。

PPRE1 的定义下面跟着一条手册自己写的警告，咱们照原文转给您：软件必须把位设对，别让 APB1 的钟超过 36 MHz<RefLink id="2" />。手册把话说得这么硬，是因为 APB1 上的外设按 36 MHz 设计，您要是把分频摘了，钟就真超了。咱们把模板的数对着它核一遍，您就知道为什么警告落不到咱们头上。

## 模板的三个分频系数

黄金模板的分频写在 `project/0_template/firmware/system.c` 的 `SystemClock_Config` 里，分频的一半咱们摘出来给您看：

```c
RCC_ClkInitTypeDef clk = {0};
clk.ClockType = RCC_CLOCKTYPE_SYSCLK | RCC_CLOCKTYPE_HCLK |
                RCC_CLOCKTYPE_PCLK1 | RCC_CLOCKTYPE_PCLK2;
clk.SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK;
clk.AHBCLKDivider = RCC_SYSCLK_DIV1; /* HCLK  = 64MHz */
clk.APB1CLKDivider = RCC_HCLK_DIV2;  /* APB1  = 32MHz */
clk.APB2CLKDivider = RCC_HCLK_DIV1;  /* APB2  = 64MHz */
HAL_RCC_ClockConfig(&clk, FLASH_LATENCY_2);
```

光读源码咱们不放心，把编译出来的固件反汇编了，看宏到底变成了什么数。工具用的是仓库自带的探针脚本，命令咱们原样贴：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SystemClock_Config
```

::: details 反汇编输出与逐字段核对（点开看）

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

:::

汇编咱们逐段读给您。`bl 80005cc <HAL_RCC_OscConfig>` 前面那几条写栈的 `str`，咱们核过是在填振荡器配置的结构体，其中 `0x380000` 咱们对出了出处，CMSIS 的 `stm32f103xb.h` 里 `RCC_CFGR_PLLMULL16` 写明等于 `0x00380000`，正是十六倍频的那一档。`bl 8000a08 <HAL_RCC_ClockConfig>` 前面填的是分频结构体，咱们逐条对数：`mov.w fp, #15` 给 ClockType 填了 0xF，四个钟是一起配的。`mov.w ip, #2` 给 SYSCLKSource 填了 2，`RCC_CFGR_SW_PLL` 对上的正是 `0x00000002`。`str r3, [sp, #8]` 存进去的是 0，AHB 是不分频的。`strd r2, r3, [sp, #12]` 把 0x400 和 0 并排存了进去，0x400 咱们对上的是 `RCC_CFGR_PPRE1_DIV2`，APB2 的 0 对上的是 `RCC_CFGR_PPRE2_DIV1`。末了 `movs r1, #2` 进 r1，它是咱们传的第二个实参，装的是等待拍数 2，咱们顺着宏翻过，`FLASH_LATENCY_2` 咱们展开之后看到的是 `FLASH_ACR_LATENCY_1`，也就是咱们见过的 `0x2UL`。宏和数对得是整整齐齐的，咱们这才放心往下算。

HAL 拿到咱们填好的结构体之后，把分频位段逐个写进了 RCC_CFGR。寄存器的门牌在哪儿，咱们从 CMSIS 的头文件算给您：RCC 挂在 AHB 外设区，基址咱们算出来是 `0x40021000`，CFGR 排在结构体的第二个字段，偏移了 0x04，算出的门牌就是 `0x40021004`。写进去的数咱们照 7.3.2 的位表拼：SW 填的是 10，选了 PLL，HPRE 填的是不分频的 0000，PPRE1 填的是除二的 100，PPRE2 填的是不分频的 000，合起来拼出的就是 `0x402`。切换完成了之后，硬件把状态位 SWS 翻成了 `10`，咱们拼的四个位段加上 SWS 合起来就是 `0x40A`。您接上调试器读整个 RCC_CFGR，读回的应当是 `0x0038040A`，多出来的 `0x380000` 是上一页 `HAL_RCC_OscConfig` 写进去的 PLLMUL 字段，写完之后咱们没再动它。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：`SystemClock_Config` 跑完之后，咱们读 0x40021004 处的 RCC_CFGR。
预期现象：咱们读 0x40021004 整个寄存器，读回的应当是 0x0038040A，其中 SW 与 SWS 位段合在咱们拼出的 0x40A 里，多出的 0x380000 是上一页写进去的 PLLMUL 字段，理由是 7.3.2 的位定义加上咱们拼出的 0x402。
手册依据：RM0008 Rev 21 的 7.3.2 节，咱们照它核对了 SW、SWS 和 PPRE1 的位定义。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 把六路钟一次算清

系数咱们核完了，各路钟的频率不再口算，写了个小程序按同一套口径算一遍，脚本放在该页的 scratch 目录里，命令和输出您都看得到：

```bash
python3 .dsh/rewrite/scratch/03-buses-and-prescalers/bus_clocks.py
```

```output
SYSCLK（PLL 输出）                   = 64 MHz
HCLK（AHB，/1）                     = 64 MHz
PCLK1（APB1，/2）                   = 32 MHz
PCLK2（APB2，/1）                   = 64 MHz
TIM1（APB2 预分频=1，不分不倍）            = 64 MHz
TIM2~7（APB1 预分频=2，×2）            = 64 MHz

拼出的 RCC_CFGR = 0x402（SW=10, HPRE=0000, PPRE1=100, PPRE2=000）
切换完成后的读回值 = 0x40A（SWS 变为 10，PLL 已接管）
SYSCLK = 64 MHz 落在 48~72 MHz 档，Flash 等待拍数 = 2
```

输出里最扎眼的一行咱们得指给您，PCLK1 跑的是 32 MHz，定时器的钟却是 64 MHz。翻倍的动作咱们一行都没写，它是硬件自己补上的，条文咱们放在下一节。

## 定时器为什么不跟着 APB1 一起慢

RM0008 的 7.2 节咱们照原文转给您：定时器的钟由硬件自动确定，APB 预分频是 1 的时候，定时器钟等于所在域的钟，否则它取所在域钟的两倍<RefLink id="1" />。规则对两片 APB 都是生效的，咱们照着把模板算一遍：APB1 的分频是 2，落在了不等于 1 的场合，所以 TIM2 到 TIM7 的钟取的是 PCLK1 的两倍，咱们算出来就是 32 × 2 = 64 MHz。APB2 的分频是 1，属于直通的场合，TIM1 拿的是 PCLK2 原样的 64 MHz，享的是既不除也不翻倍的待遇。两条路殊途同归的，咱们算下来六个定时器全站在 64 MHz 上。

```mermaid
flowchart LR
    PLL["PLL 输出 SYSCLK 64 MHz"] --> AHB["AHB 预分频 ÷1"]
    AHB --> HCLK["HCLK 64 MHz：内核、Flash、SRAM、DMA"]
    HCLK --> P1["APB1 预分频 ÷2"]
    P1 --> PCLK1["PCLK1 32 MHz：USART2~3、I2C 等"]
    PCLK1 --> X2["硬件 ×2"]
    X2 --> T2["TIM2~7 计数钟 64 MHz"]
    HCLK --> P2["APB2 预分频 ÷1"]
    P2 --> PCLK2["PCLK2 64 MHz：GPIO、USART1、ADC 前级"]
    PCLK2 --> T1["TIM1 计数钟 64 MHz（预分频=1，不翻倍）"]
```

为什么要补翻倍的动作，手册没写的恰恰是动机，咱们把手册翻了又翻也没翻到。笔者把自己想的一层放在这儿供您掂量：定时器靠数拍计时，分辨率由钟的快慢直接决定，若让定时器跟着 APB1 一路除到了 32 MHz，挂在大桥上的定时器就平白慢了一档。硬件把补偿自动做了，做还是不做的分岔取决于分频系数，软件就不用再操心一个开关了。手册能作证的是规则本身，外加的只有“由硬件自动确定”的半句，笔者的动机解释算推测，您照实记就行。

::: warning
定时器的计数钟和定时器寄存器所在的 APB 是两个口径，咱们得给您分清。您算重装值、算 PWM 频率的时候，要拿的是翻倍之后的计数钟，要是拿了 PCLK1 直接代进去，算出的时间就差一倍。
:::

APB2 的路上还藏着第四道预分频器，咱们也在这儿认个脸：ADC 专用的 ADCPRE 从 PCLK2 里再除出 2、4、6 或 8 供 ADC 用，手册给的上限是 14 MHz<RefLink id="1" />。黄金模板的工程里还没用到 ADC，咱们到外设站再动它。

## 兑现内存系统一章的旧话

内存系统一章算等待拍的时候，咱们留过两句没展开的话，这一页都到齐了。头一句说的是 64 MHz 为什么配两等待，咱们在 RM0008 的 3.3.3 节查到按 SYSCLK 划的三档，24 MHz 以下的是零等待，24 到 48 的档是一等待，48 到 72 的档是两等待<RefLink id="3" preview="RM0008 Rev 21, 3.3.3 Flash memory" />。当时咱们还核过一个口径，表里的变量是 SYSCLK，换算的时候按哪个钟查档，要看的是 AHB 分没分过频。现在您把 HPRE 调出来看，读到的是 0000，SYSCLK 跟 HCLK 在该工程里是相等的，两个名字指的是同一个 64 MHz，落在了第三档，配的是两等待。哪天您把 AHB 分了频，SYSCLK 还是原来的 64，HCLK 就慢下来了，Flash 的等待档仍然按 SYSCLK 查，两套口径就得让咱们分开算了。当时的原文和完整档位表在[等待周期](../../03-memory/03-memory-physics/02-wait-states)那一页。

另一处沾着分频的，是 RM0008 在 HPRE 的位定义下面挂的提醒：AHB 用了不等于 1 的分频时，预取缓冲就得保持开着的状态，咱们在[预取那一页](../../03-memory/03-memory-physics/03-prefetch-buffer)把理由接过了，等待档按 SYSCLK 定而 HCLK 被分慢，两头节奏的差要靠预取垫平。预取那一页接过它的时候，黄金模板的 AHB 分频还是 1，咱们当时用不上它。现在分频系数就在您眼前的反汇编里，HPRE 的 0000 是咱们逐位核过的，哪天您把 AHB 分了频，就得回头把预取保持开启的位定义再翻出来。

还有一处是跟分频直接沾边的，异常与中断一章已经替咱们跑过一轮：SysTick 的钟源有两个选项，内核钟的 HCLK，或者走的是 HCLK 除八。模板选的是前者，64 MHz 的钟每秒数六千四百万拍，重装值 63999 怎么配出来的，[HAL 初始化到 Delay 那一页](../../04-exceptions/02-systick/02-from-hal-init-to-delay)把链条走全了，咱们在这儿不重复算。

## 收在下一个分岔口

到这里咱们把 SYSCLK 之后的三条路都算清了，HCLK 的 64 MHz 喂着内核和存储，PCLK1 的 32 MHz 喂着慢桥上的外设，PCLK2 的 64 MHz 喂着快桥，定时器由硬件倍回了 64。可是钟送到了外设的输入端，可它未必就工作起来了，RCC 还有一层闸门管着每个外设的钟开没开，咱们写寄存器之前不开钟，写了也白写。下一页咱们去看[外设时钟开关、复位与 MCO](./04-peripheral-clock-gates)，咱们把这些闸门挨个认一遍。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2 Clocks"
    quotes="Several prescalers allow the configuration of the AHB frequency, the high speed APB (APB2) and the low speed APB (APB1) domains. The maximum frequency of the AHB and the APB2 domains is 72 MHz. The maximum allowed frequency of the APB1 domain is 36 MHz. || The timer clock frequencies are automatically fixed by hardware. There are two cases: 1. if the APB prescaler is 1, the timer clock frequencies are set to the same frequency as that of the APB domain to which the timers are connected. 2. otherwise, they are set to twice (×2) the frequency of the APB domain to which the timers are connected. || The RCC feeds the Cortex System Timer (SysTick) external clock with the AHB clock (HCLK) divided by 8."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.2 Clock configuration register (RCC_CFGR)"
    quotes="Bits 13:11 PPRE2: APB high-speed prescaler (APB2). 0xx: HCLK not divided, 100: HCLK divided by 2 || Bits 10:8 PPRE1: APB low-speed prescaler (APB1). Warning: the software has to set correctly these bits to not exceed 36 MHz on this domain. || Bits 7:4 HPRE: AHB prescaler. Note: The prefetch buffer must be kept on when using a prescaler different from 1 on the AHB clock."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3 Embedded Flash memory"
    quotes="- 0 wait states, if 0 < SYSCLK ≤ 24 MHz - 1 wait state, if 24 MHz < SYSCLK ≤ 48 MHz - 2 wait states, if 48 MHz < SYSCLK ≤ 72 MHz"
  />
</ReferenceCard>
