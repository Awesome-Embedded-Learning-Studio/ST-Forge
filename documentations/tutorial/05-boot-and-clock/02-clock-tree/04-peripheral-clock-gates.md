---
title: 外设时钟开关、复位与 MCO
description: 外设寄存器写不进去，头一个该查的是它的时钟开没开。这一页把三本使能名册、两本复位名册逐位认全，再把黄金模板里那个开门宏的反汇编对到 0x40021018 上，最后说 MCO 怎么把节拍送出芯片。
chapter: 5
order: 4
tags:
  - blue-pill
  - cortex-m3
  - clock
difficulty: intermediate
---

# 外设时钟开关、复位与 MCO

上一页咱们把 AHB 和两条 APB 的分频算完，节拍一路走到了每个外设的门口。不过闸是存在的，咱们在[内存系统讲时钟使能那一页](../../03-memory/02-bus-matrix/05-clock-gating)跟它打过照面，那一页咱们把这事交代成两半，读的那一半是手册的注，时钟没开的时候读回来的永远是零，写入落了地也是白落，是手册没明说、咱们按读不到推出来的那一半。那一页把实验在模拟器里摆了一遍，结果明写着模拟器没建到时钟门控，没开门的写照样落地，板上验证的那一笔还留在没填的槽位里。这一页把闸门本身给您讲全，讲它的来历、它的开关在哪一位、按错了怎么把外设恢复出厂的状态，顺带认一个能把节拍送出芯片的引脚。

## 时钟为什么默认全关

答案藏在 RM0008 系统架构一节的一句话里，咱们原样搬给您：每次器件复位完了之后，所有外设的时钟都被关闭，SRAM 和 FLITF 是仅有的两个例外。您要用某个外设，就得在使能寄存器里把它的时钟打开，手册点出的名册有三本，挂在 AHB 上的外设找 RCC_AHBENR，挂 APB2 的找 RCC_APB2ENR，挂 APB1 的找 RCC_APB1ENR<RefLink id="1" preview="RM0008 Rev 21, 3.1 System architecture：复位后外设时钟全关，例外是 SRAM 与 FLITF" />。FLITF 这个名字咱们补一句，它是 Flash 接口的缩写，内存那一章的挂载表里，0x40022000 那个位置住的 Flash 接口，说的就是它。

设计者这么定是有算计的。咱们上一页刚算过分频，每个挂在总线上的外设，它身后都跟着一份会翻动的逻辑电路。上电那一刻您一个外设都还没用上，空翻的电路烧掉的电全是白烧的。所以硬件把默认值定成了全关，您要用哪个就开哪个，一上电整个芯片里只剩内核和内存必需的电路在跳。您要找某个外设的使能位，看它挂在哪条总线上的话，就去对应的名册里翻，这样的名册一共三本，咱们在[总线那一页](./03-buses-and-prescalers)已经把外设怎么分到三条总线上认过了。

您光认开关的位置还不够，手册在三个使能寄存器的小节里都垫了同一条注，外设的时钟不活跃的时候，它的寄存器值软件可能读不到，读回来的永远是 0x0<RefLink id="2" preview="RM0008 Rev 21, 7.3.7 RCC_APB2ENR 的 Note" />。咱们在内存那一章引过它，板上读回零的那笔实验还没补。按手册的口径，时钟没开的时候，读回来的永远是零，外设整个像没焊上去的一样。所以“外设怎么喊都不应”的头号排查项，就是去 RCC 里看它的时钟位。

## 开关在哪一位

咱们拿黄金模板开 GPIOC 那一下当标本，标本就在模板 main.c 的第 16 行：

```c
__HAL_RCC_GPIOC_CLK_ENABLE();
```

这个宏是 HAL 替您把位按下去的手。位的定义住在 CMSIS 的器件头文件里，咱们把定义 grep 出来给您看：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh path Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
grep -n "RCC_APB2ENR_IOPCEN\|define RCC_BASE\|define AHBPERIPH_BASE" \
  third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
584:#define AHBPERIPH_BASE        (PERIPH_BASE + 0x00020000UL)
622:#define RCC_BASE              (AHBPERIPH_BASE + 0x00001000UL)
1287:#define RCC_APB2ENR_IOPCEN_Pos               (4U)
1288:#define RCC_APB2ENR_IOPCEN_Msk               (0x1UL << RCC_APB2ENR_IOPCEN_Pos)  /*!< 0x00000010 */
1289:#define RCC_APB2ENR_IOPCEN                   RCC_APB2ENR_IOPCEN_Msk            /*!< I/O port C clock enable */
```

数对到手册上就齐了。RCC 这一撮寄存器的基地址是 0x40021000，APB2ENR 在它里头的偏移是 0x18，咱们把两个数加起来，加出来的落点是 0x40021018。IOPCEN 挂在位表的第 4 位上，管的正是 C 口的时钟开关。RM0008 把 APB2ENR 的整张位表列在第 112 到 114 页，位表往高的一头走，从第 4 位的 IOPCEN 起依次排着 IOPDEN、IOPEEN 一路到 IOPGEN，往低的另一头是 IOPBEN、IOPAEN 和 AFIOEN，最后这个管的是复用功能 IO 的时钟。USART1、SPI1、ADC 和 TIM1 都是挂在 APB2 上的，它们的位也都在同一张表里<RefLink id="3" preview="RM0008 Rev 21, 7.3.7：APB2ENR 地址 0x18，复位值 0x0000 0000，Bit 4 IOPCEN" />。

宏展开之后干了什么，咱们拿真固件的反汇编看。黄金模板的 main 编译出来是这个样子：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=main
```

```output

/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

0800010c <main>:
 800010c:	e92d 4800 	stmdb	sp!, {fp, lr}
 8000110:	b086      	sub	sp, #24
 8000112:	f000 f8af 	bl	8000274 <HAL_Init>
 8000116:	f44f 5b00 	mov.w	fp, #8192	@ 0x2000
 800011a:	f000 f82b 	bl	8000174 <SystemClock_Config>
 800011e:	f04f 0c01 	mov.w	ip, #1
 8000122:	2102      	movs	r1, #2
 8000124:	2202      	movs	r2, #2
 8000126:	e9cd bc02 	strd	fp, ip, [sp, #8]
 800012a:	e9cd 1204 	strd	r1, r2, [sp, #16]
 800012e:	4b0f      	ldr	r3, [pc, #60]	@ (800016c <main+0x60>)
 8000130:	480f      	ldr	r0, [pc, #60]	@ (8000170 <main+0x64>)
 8000132:	699a      	ldr	r2, [r3, #24]
 8000134:	a902      	add	r1, sp, #8
 8000136:	f042 0210 	orr.w	r2, r2, #16
 800013a:	619a      	str	r2, [r3, #24]
 800013c:	699b      	ldr	r3, [r3, #24]
 800013e:	f003 0310 	and.w	r3, r3, #16
 8000142:	9301      	str	r3, [sp, #4]
 8000144:	9b01      	ldr	r3, [sp, #4]
 8000146:	f000 f925 	bl	8000394 <HAL_GPIO_Init>
 800014a:	2201      	movs	r2, #1
 800014c:	f44f 5100 	mov.w	r1, #8192	@ 0x2000
 8000150:	4807      	ldr	r0, [pc, #28]	@ (8000170 <main+0x64>)
 8000152:	f000 fa2d 	bl	80005b0 <HAL_GPIO_WritePin>
 8000156:	f44f 707a 	mov.w	r0, #1000	@ 0x3e8
 800015a:	f000 f8af 	bl	80002bc <HAL_Delay>
 800015e:	f44f 5100 	mov.w	r1, #8192	@ 0x2000
 8000162:	4803      	ldr	r0, [pc, #12]	@ (8000170 <main+0x64>)
 8000164:	f000 fa28 	bl	80005b8 <HAL_GPIO_TogglePin>
 8000168:	e7f5      	b.n	8000156 <main+0x4a>
 800016a:	bf00      	nop
 800016c:	40021000 	.word	0x40021000
 8000170:	40011000 	.word	0x40011000
```

咱们把写使能寄存器的几条指令挑出来逐条对。地址池里的 0x40021000 被头一条 ldr 装进 r3，它就是 RCC 的基地址，跟头文件里的 RCC_BASE 对上了。接着 `ldr r2, [r3, #24]` 把偏移 24 处（也就是 0x18）的 APB2ENR 读进 r2，`orr.w r2, r2, #16` 把位表第 4 位的格子置成 1，`str r2, [r3, #24]` 又写回原来的地方。基地址 0x40021000 加上偏移 24 得出来的，正是手册给的 0x40021018。

宏留下的立即数 16，写出来的就是 0x10，咱们把它逐位对一遍就明白宏为什么挑这个数了。0x10 的二进制写出来是 0b10000，咱们从右往左数过去，数到的第 4 位才是 1，其余的格全是 0。而 APB2ENR 的位表里，第 4 位那个格的名字叫 IOPCEN。所以宏的读改写动的只有 C 口时钟的开关，别的位您碰都不用碰。这也是这类寄存器的通用读法，您哪天在别的例子里看到 `RCC->APB2ENR |= 0x00004000`，您也拿位表对一遍，对出来的第 14 位是 USART1EN，说的就是开串口 1 的时钟。

```mermaid
flowchart LR
    A["main.c 第 16 行<br/>__HAL_RCC_GPIOC_CLK_ENABLE()"] --> B["SET_BIT<br/>读 APB2ENR，或上 0x10，写回"]
    B --> C["0x40021018<br/>APB2ENR 第 4 位 IOPCEN 变 1"]
    C --> D["GPIOC 的时钟开了<br/>后续 HAL_GPIO_Init 才写得进去"]
    style D stroke:#4a7
```

写到这儿还有一个细节值得咱们停下，反汇编里写完那一下之后还跟了三行，`ldr r3, [r3, #24]` 又读了一次、`and.w` 留下了第 4 位、随后又搬了两次。这几行多出来的动作，是宏自己写的回读。宏的原文咱们从 HAL 头文件里引出来：

```bash
cd /home/charliechen/ST-forge
grep -n -A 7 "#define __HAL_RCC_GPIOC_CLK_ENABLE" \
  third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Inc/stm32f1xx_hal_rcc.h
```

```output
517:#define __HAL_RCC_GPIOC_CLK_ENABLE()   do { \
518-                                        __IO uint32_t tmpreg; \
519-                                        SET_BIT(RCC->APB2ENR, RCC_APB2ENR_IOPCEN);\
520-                                        /* Delay after an RCC peripheral clock enabling */\
521-                                        tmpreg = READ_BIT(RCC->APB2ENR, RCC_APB2ENR_IOPCEN);\
522-                                        UNUSED(tmpreg); \
523-                                      } while(0U)
```

ST 在注释里自己写明了用途，说的就是使能之后垫的一小段延时。道理咱们给您捋一下，使能位写完了之后，时钟信号得花上几个周期才真正铺到外设的电路上，紧跟着的那次访问有可能跑在时钟的前头。回读这一下逼着 CPU 在 RCC 上等了一个来回，刚好的几个周期就垫掉了，读回来的值本身没人用，宏末尾那句 UNUSED 就是明说它是当垫脚用的。您自己写寄存器的时候要是懒得记这些，用 HAL 的宏就够了，垫延时的事宏替您记着呢。

## 复位寄存器是干什么的

时钟开了、外设配好了，哪天配置乱了想整个推倒重来，RCC 里还备着两本复位名册给您用。APB2 那本的名字叫 RCC_APB2RSTR，它的偏移是 0x0C，给的复位值是 0x0000 0000。APB1 那本的名字叫 RCC_APB1RSTR，它的偏移是 0x10，给的复位值是零<RefLink id="4" preview="RM0008 Rev 21, 7.3.4 与 7.3.5：两本复位名册的地址与位义" />。复位名册的位排布跟使能名册一一对应，APB2RSTR 的第 4 位叫 IOPCRST，管的还是 C 口，只是按下去的效果换了一个。

手册写的位义很干脆，咱们原样转述给您：这些位是由软件置位和清除的，写 0 的时候没有效果，写 1 复位的就是对应的外设。咱们拿 C 口当例子把这个动作说全，往 APB2RSTR 的第 4 位写 1 下去，GPIOC 里的所有寄存器回到了复位值，等于把这一组寄存器恢复了出厂的状态，然后您再写 0 回去，外设就干干净净地等着重新配置了。它跟整颗芯片复位的区别就在范围上，整颗复位连内核带所有的外设都要来一遍，复位寄存器只动您指定的那个外设，内核跑着的程序一点不受影响。

::: warning
您写 1 复位过外设之后，同一位得让您写回 0。手册说这些位是由软件置位和清除的，写下去的位要是停在 1，外设就一直处在复位的状态下，您接着配什么都会被它按回去。ST 自己的 HAL 也是这么干的，置位用的是 `__HAL_RCC_GPIOC_FORCE_RESET()`，跟着的清位叫 `__HAL_RCC_GPIOC_RELEASE_RESET()`，两笔凑成了一对。
:::

两本名册合起来还差了 AHB 的一条腿，AHB 的总线上没有对应的外设复位寄存器，手册第 7 章里给 AHB 的只有使能寄存器 RCC_AHBENR，它的偏移是 0x14，手册给的复位值是 0x0000 0014。挂在 AHB 上的 DMA、CRC 这些外设要复位的时候，得走各自外设自己的控制位，手册把各个控制位写在对应外设自己的章节里。另外您留意 AHBENR 的复位值，它是 0x14 而不是零，第 2 位的 SRAMEN 和第 4 位的 FLITFEN，出厂的时候就是 1。系统架构里说的“SRAM 和 FLITF 是仅有的两个例外”，在这个复位值里落成了第 2 位和第 4 位的两个 1，两个接口的时钟上电就开着，所以内核才够得着 Flash 和内存。

## 把节拍送出芯片：MCO

开关讲完了，咱们顺带认一个跟 RCC 关系很近的引脚功能。芯片能把内部的时钟原样送到外面给您量，这项功能的名字叫 MCO（microcontroller clock output，也就是微控制器的时钟输出）。RM0008 的 7.2.10 节写明，您从四个信号里选一个送到 MCO 引脚上就行，候选的是 SYSCLK、HSI、HSE、PLL 除以 2，选哪一个由 RCC_CFGR 里的 MCO 位定<RefLink id="5" preview="RM0008 Rev 21, 7.2.10 Clock-out capability" />。[时钟源那一页](./01-clock-sources)咱们拿它量过 HSI 和 HSE，这一页补上配置它的手续和它的位表。

您在 RCC_CFGR 里能找到 MCO 的位表，MCO 占的是第 26 到 24 位，三位编码列在下面的表里。CMSIS 的头文件里，对应的五个常量也都在，咱们数过，您取 SYSCLK 档用的常量是 `RCC_CFGR_MCO_SYSCLK`，它给的值是 0x04000000，正好是 100 放进第 26 到 24 位的样子。MCO 用的引脚是 PA8，数据手册的引脚定义表里，PA8 那一行的复用功能一栏写的是 TIM1_CH1 和 MCO<RefLink id="6" preview="RM0008 Rev 21, 7.3.1 RCC_CFGR：MCO[2:0] 位编码，DS5319 引脚定义表 PA8 行" />。

| MCO 编码 | 选中的输出 |
| --- | --- |
| 0xx | 不输出 |
| 100 | SYSCLK |
| 101 | HSI |
| 110 | HSE |
| 111 | PLL 时钟除以 2 |

配它的手续一共三道。咱们头一道办的是选档，把 RCC_CFGR 里的 MCO 位写成选中的编码，您要量 SYSCLK，写进去的值就是 0x04000000，取哪个数照着上一段的编码表来。剩下两道是咱们替 PA8 这根脚办的：MCO 是个复用的功能，PA8 这根脚得配成复用推挽的输出，手册 7.2.10 节写了对应 GPIO 口的配置寄存器要编程为复用模式。配 GPIO 又回到了这一页的正题，GPIOA 是挂在 APB2 上的，它的时钟也得开起来，开的就是 APB2ENR 的第 2 位 IOPAEN，上面几节讲的手续在这都用得上。手册在 CFGR 的 MCO 位下还垫了一条提醒，说 SYSCLK 送到 MCO 上输出的时候，输出的频率不得超过 50 MHz，那是 IO 速度的上限<RefLink id="6" />。咱们的模板配到了 64 MHz，超线了，所以您想量 SYSCLK 档，得把系统的时钟降回 48 MHz 以内，或者改量 PLL 除以 2 的那一档，64 除以 2 出来的 32 MHz 稳稳在线内。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，示波器或频率计的探针夹上 PA8）。
要观察什么：咱们把 MCO 配成输出 SYSCLK，拿频率计量 PA8 上的时钟频率，再对照一次系统时钟的分频算式。
预期现象：咱们在默认模板配置下应读到 64 MHz 才对，可它超过 50 MHz 的 IO 上限，按手册提醒咱们改量 PLL/2 档，应读到接近 32 MHz 的稳定读数。
手册依据：RM0008 的 7.2.10 节写明 MCO 能输出 SYSCLK 与 PLL/2，7.3.1 节的 MCO 位下注明 SYSCLK 的输出不得超过 50 MHz。
记录：待填的模板，咱们还没在开发板上验证过，探针还没接到 PA8 的脚上。
:::

## 这一页跟下一页

开关、复位、输出都归在 RCC 的名下，您现在手里有了完整的位表对照法，看到任何使能位的时候，看它挂的是哪条总线，再去对应的名册里按位找。下一页咱们把节拍换算成时间，您的系统时钟是多少兆赫兹，一个 HAL_Delay(1000) 到底数了多久，[算一个节拍](./05-calculate-a-tick)那一页把这个数算给您看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.1 System architecture"
    quotes="After each device reset, all peripheral clocks are disabled (except for the SRAM and FLITF). || Before using a peripheral you have to enable its clock in the RCC_AHBENR, RCC_APB2ENR or RCC_APB1ENR register."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.6 / 7.3.7 / 7.3.8 Note"
    quotes="When the peripheral clock is not active, the peripheral register values may not be readable by software and the returned value is always 0x0."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.6 / 7.3.7"
    quotes="RCC_AHBENR: Address offset 0x14, Reset value 0x0000 0014 || RCC_APB2ENR: Address 0x18, Reset value 0x0000 0000 || Bit 4 IOPCEN: IO port C clock enable"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.4 / 7.3.5"
    quotes="RCC_APB2RSTR: Address offset 0x0C, Reset value 0x0000 0000 || RCC_APB1RSTR: Address offset 0x10, Reset value 0x0000 0000 || Bit 4 IOPCRST: IO port C reset, Set and cleared by software, 0: No effect, 1: Reset IO port C"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.2.10 Clock-out capability"
    quotes="The microcontroller clock output (MCO) capability allows the clock to be output onto the external MCO pin. The configuration registers of the corresponding GPIO port must be programmed in alternate function mode. || One of 4 clock signals can be selected as the MCO clock: SYSCLK, HSI, HSE, PLL clock divided by 2."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.1 RCC_CFGR 与 DS5319 引脚定义表"
    quotes="Bits 26:24 MCO: Microcontroller clock output, 0xx: No clock, 100: System clock (SYSCLK) selected, 101: HSI clock selected, 110: HSE clock selected, 111: PLL clock divided by 2 selected || When the System Clock is selected to output to the MCO pin, make sure that this clock does not exceed 50 MHz (the maximum IO speed). || PA8: I/O FT, TIM1_CH1 / MCO"
  />
</ReferenceCard>
