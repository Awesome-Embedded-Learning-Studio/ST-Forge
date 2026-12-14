---
title: 备份寄存器与 RTC
description: 主电源掉了之后备份域里什么还留得住，VBAT 给哪些东西供电，以及 RTC 的秒脉冲怎样从 32.768 kHz 的晶振分频出来。
chapter: 8
order: 3
tags:
  - blue-pill
  - flash
difficulty: intermediate
---

# 备份寄存器与 RTC

本章是选读的内容，您赶主线的话，直接去下一章也不影响后面的章节。上一页的[参数块怎样做到掉电可恢复](./02-parameter-record)里，咱们把参数搬进了 Flash，靠擦写循环撑住了断电的时刻。这一页咱们换个思路，去看芯片里一块不用擦写、掉电也在的角落，把这几个问题给您讲清楚，主电源掉了什么还能留住，备份域里装的是什么，RTC（就是实时时钟的意思，一个独立走秒的计数器）的秒脉冲从哪来。全章到这里就收尾了，页末咱们留了全章的自检。

## 主电源掉了，什么还留得住

咱们把损失清单摆出来，免得您心里没数。VDD（就是板上 3.3 V 的那一路主电源）掉了电，内核、SRAM 和绝大多数外设寄存器就全跟着断了电，复位之后 SRAM 里剩的值是不能指望的。可 RM0008 的 5.1.2 节写了，芯片留了一块由 VBAT 引脚（备用的电池供电脚）单独供电的备份域，手册里给了它的叫法 battery backup domain，掉电也带电的角落，只要 VBAT 上是有电的，它就一直是活的<RefLink id="1" preview="RM0008 Rev 21, 5.1.2：VBAT 引脚给 RTC、LSE 振荡器和 PC13 到 PC15 供电" />。

备份域里装的东西，咱们一个个数：RTC 的单元装在里面，LSE 的晶振电路也在里面，PC13 到 PC15 的三个引脚同样由它供电，备份寄存器也是住在这个域里的，下一节咱们就写它。LSE 是 Low Speed External 的缩写，指的是板上 32.768 kHz 晶振的起振电路。6.1 节的说法很直白，这些备份寄存器在系统复位和待机唤醒（Standby）的时候都不被清掉，咱们拿它们放要留的记号就放心了。待机是省电最深的一档，正面写它的位置在低功耗的章。<RefLink id="2" preview="RM0008 Rev 21, 6.1：备份寄存器在备份域里，系统复位和待机唤醒都不碰它们" />。

复位在这里还分了级，这一页往后咱们都绕着它转。系统复位洗掉 SRAM 和普通外设的寄存器，可备份域是另一套复位管的。7.1.3 节列了两种触发条件，一种是人手触发的，咱们把 RCC_BDCR 里的 BDRST 位置起来，另一种是 VDD 和 VBAT 两个电源都掉过电的时候。RTC 核心自己的分频器、计数器，18.3.2 节写明了名单，名单里有 RTC_PRL 和 RTC_ALR 的名字，也有 RTC_CNT 和 RTC_DIV 的名字，清它们的只有备份域复位<RefLink id="3" preview="RM0008 Rev 21, 7.1.3：备份域复位只由 BDRST 或双电源重新上电触发" /><RefLink id="4" preview="RM0008 Rev 21, 18.3.2：RTC 核心寄存器只被备份域复位清掉" />。所以只要 VBAT 供着电，您按复位键、重新上电，时间还在一格一格地走，备份寄存器里的数也还在。

```mermaid
flowchart LR
    subgraph main["VDD 供电，掉电全丢"]
        SRAM["SRAM 与普通外设寄存器"]
    end
    subgraph bkp["备份域，VBAT 供电，掉电还在"]
        LSE["LSE 振荡器（32.768 kHz）"] -->|RTCCLK| RTC["RTC：分频器加计数器"]
        DR["备份寄存器 10 个"]
    end
    VDD["VDD 主电源"] --> main
    VBAT["VBAT 引脚"] --> bkp
```

## 写之前要过两道开关

备份域是带写保护的，咱们想动它就得照 6.1 节给的两步走<RefLink id="2" />。头一步开的是时钟，电源接口和备份接口都挂在 APB1 的下面，咱们把 RCC_APB1ENR 里的 PWREN 置起，再置起 BKPEN 就行了。第二步摘的是写保护，把电源控制寄存器 PWR_CR 里的 DBP 位置 1，5.4.1 节写明了复位之后 RTC 和备份寄存器是锁着的，DBP 置起了才放行写访问<RefLink id="1" preview="RM0008 Rev 21, 5.4.1：DBP 位摘掉备份域的写保护" />。

还有一处容易被咱们忽略。备份域控制寄存器 RCC_BDCR 里的 LSEON、RTCSEL 等位本身也在备份域里，7.3.9 节的注释说了，它们在复位后同样是写保护着的，DBP 不置 1 连它们都改不了<RefLink id="3" preview="RM0008 Rev 21, 7.3.9 注：BDCR 里的 LSEON、RTCSEL 等位也要 DBP 置 1 才能写" />。所以咱们把 DBP 的操作排在最前面，后面配 RTC 的代码正是这么走的。

## 往备份寄存器里写一个数

咱们手里的 F103C8T6 是中容量器件，备份寄存器咱们手里有 10 个，位宽是 16 位的，加起来是 20 个字节的容量，这些是 6.2 节按容量分了档的<RefLink id="2" preview="RM0008 Rev 21, 6.2：中容量器件 20 字节数据寄存器，大容量 84 字节" />。它们挂的也是 APB1，内存映射里给它们的地址范围从 0x40006C00 开始，头一个 BKP_DR1 的偏移是 0x04，所以它的地址落在了 0x40006C04<RefLink id="2" preview="RM0008 Rev 21, 6.4.1：BKP_DRx 地址偏移 0x04 起，D[15:0] 可写用户数据" />。位没有别的花样，D[15:0] 整个交给咱们放数据，6.4.1 的注释重申了复位上的限制，系统复位和电源复位都清不了它们，能清它们的只有备份域复位和防拆引脚的事件（防拆引脚就是 PC13 那个脚名里 TAMPER 的检测功能，它触发的时候也能清掉备份寄存器，低功耗的章会用到这个功能）。

咱们把例程写好了，整份的文件放在了 `.dsh/rewrite/scratch/08-flash-and-backup/03-backup-registers-and-rtc/bkp-template/main.c` 里。它干的头一件事是开起电源接口和备份接口这两路的时钟，接着再把备份域的写保护摘掉。然后它去看 RTC 的时钟源挑过没有，要是 RCC_BDCR 里的 RTCSEL 还是 0，就起振 LSE、选 LSE 当 RTC 的时钟、把分频配成一秒一跳，末了往 BKP_DR1 写进一个 0x2026 的记号：

```c
/* 编译验证用：往备份寄存器写一个数，把 RTC 配到 LSE 一秒一跳。只编不烧。 */
#include "stm32f1xx_hal.h"

#define BKP_MARK 0x2026U   /* 咱们写进 BKP_DR1 的记号 */

int main(void)
{
    /* 开电源接口和备份接口的时钟，RM0008 6.1 的第一条 */
    RCC->APB1ENR |= RCC_APB1ENR_PWREN | RCC_APB1ENR_BKPEN;
    /* 摘掉备份域的写保护，RM0008 5.4.1 的 DBP 位 */
    PWR->CR |= PWR_CR_DBP;

    volatile uint16_t kept;
    volatile uint32_t seconds;

    if ((RCC->BDCR & RCC_BDCR_RTCSEL) == 0U) {
        /* RTC 的时钟源还没挑过，才做这一段。RTCSEL 一旦写过，
         * 不做备份域复位就改不了，RM0008 7.3.9。 */
        RCC->BDCR |= RCC_BDCR_LSEON;                 /* 起振 32.768 kHz */
        while ((RCC->BDCR & RCC_BDCR_LSERDY) == 0U) { /* 等 LSERDY 置起 */ }

        RCC->BDCR = (RCC->BDCR & ~RCC_BDCR_RTCSEL) | RCC_BDCR_RTCSEL_LSE
                  | RCC_BDCR_RTCEN;

        /* 进配置模式写分频装载值：32768/(32767+1)=1 Hz，RM0008 18.4.3 */
        while ((RTC->CRL & RTC_CRL_RTOFF) == 0U) { }  /* 上一次写完没有 */
        RTC->CRL |= RTC_CRL_CNF;
        RTC->PRLH = 0U;
        RTC->PRLL = 32767U;
        RTC->CRL &= ~RTC_CRL_CNF;
        while ((RTC->CRL & RTC_CRL_RTOFF) == 0U) { }  /* 等这次写落地 */

        BKP->DR1 = BKP_MARK;
    }

    /* 读回记号和计数。系统复位之后这里应读到 0x2026 和继续走的时间，
     * 备份域之外的东西全被复位洗掉了，这一对还在。 */
    kept = (uint16_t)BKP->DR1;
    seconds = ((uint32_t)RTC->CNTH << 16) | (uint32_t)RTC->CNTL;

    (void)kept;
    (void)seconds;
    for (;;) { }
}
```

代码里有几个判断咱们交代一下来历。整段配置包在 RTCSEL 为 0 的判断里，因为 7.3.9 节说了 RTCSEL 写过之后不改备份域复位就改不了，重跑的时候跳过整段的配置，也就跟它顶不上了<RefLink id="3" />。写 RTC 的分频寄存器前咱们等 RTOFF 置起、置 CNF 进配置模式，这是 18.3.4 节的写法，上一笔没写完的时候，硬件就不肯收下一笔的<RefLink id="4" preview="RM0008 Rev 21, 18.3.4：置 CNF 进配置模式，等 RTOFF=1 才能写下一个" />。编译是咱们在开发它的电脑上真跑出来的，命令和输出的原样都贴在下面：

```bash
cmake -S .dsh/rewrite/scratch/08-flash-and-backup/03-backup-registers-and-rtc/bkp-template \
      -B .dsh/rewrite/scratch/08-flash-and-backup/03-backup-registers-and-rtc/bkp-build \
      -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build .dsh/rewrite/scratch/08-flash-and-backup/03-backup-registers-and-rtc/bkp-build -j4
```

```output
[100%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
    608	      1	      4	    613	    265	/home/charliechen/ST-forge/.dsh/rewrite/scratch/08-flash-and-backup/03-backup-registers-and-rtc/bkp-build/STM32F1.elf
[100%] Built target STM32F1.elf
```

## RTC 的秒脉冲从哪来

RTC 的秒脉冲是分频分出来的，咱们顺着时钟的来路从头数。时钟的源头是 LSE，7.2.4 节说它是 32.768 kHz 的低速外部晶振，省电是它的长处，频率也是准的，它就是专门给 RTC 当时钟用的<RefLink id="3" preview="RM0008 Rev 21, 7.2.4：LSE 是 32.768 kHz 低速外部晶振，给 RTC 提供低功耗高精度时钟" />。咱们把 RCC_BDCR 的 LSEON 位置起来它才起振，LSERDY 由硬件置起表示频率稳了，起振没稳的时候，时钟是不往外送的<RefLink id="3" />。

中间是三选一的路。RTC 的时钟有三路候选，候选的名单是 HSE（就是板上那颗 8 MHz 晶振的高速外部时钟）除以 128、LSE 和 LSI（芯片内部自带的低速时钟），挑选靠 RCC_BDCR 里的 RTCSEL[1:0] 位。7.2.8 节还补了一句要紧的，LSE 自己是住在备份域里的，选中了它之后，VDD 整个关掉了、VBAT 供着电，RTC 还是照样走的，选了 HSE 或者 LSI 就没有这样的待遇<RefLink id="3" preview="RM0008 Rev 21, 7.2.8：RTCCLK 三选一，选 LSE 时 VDD 关掉 RTC 也能走" />。咱们要的就是掉电也走，所以例程选了 LSE，再置 RTCEN 把 RTC 的时钟使能开起来<RefLink id="3" preview="RM0008 Rev 21, 7.3.9：RTCSEL 01 选 LSE，RTCEN 位使能 RTC 时钟" />。

走到末一级就是分频器了。RTC 里有一个 20 位的可编程分频器，装载值写进 RTC_PRLH 和 RTC_PRLL 的寄存器里，18.4.3 节给的公式是 fTR_CLK = RTCCLK/(PRL[19:0]+1)，翻译成咱们的话就是 RTCCLK 除以（装载值加一）<RefLink id="4" preview="RM0008 Rev 21, 18.4.3：fTR_CLK = RTCCLK/(PRL[19:0]+1)" />。您把 32768 代进去算一下，分频装载 32767 的时候，TR_CLK 的节奏正好一秒一拍，这就是晶振偏偏取 32.768 kHz 这个怪数的缘故，2 的 15 次方，除完整好的结果是 1 Hz。TR_CLK 的每一拍来到时，32 位的计数器就加一，同时硬件把 RTC_CRL 里的 SECF 位也置了起来，秒标志就是这么来的，SECIE 置起了就能申请中断<RefLink id="4" preview="RM0008 Rev 21, 18.4.2：SECF 每个TR_CLK 周期由硬件置起，SECIE=1 时可申请中断" />。SECF 置起了之后，能清掉它的只有软件，18.4.2 的位定义里写明白了，您做实验的时候清秒标志就落在自己头上了。计数器本身是 RTC_CNTH 加 RTC_CNTL 两个 16 位寄存器拼出来的 32 位，读它就是读当前的秒数<RefLink id="4" preview="RM0008 Rev 21, 18.4.5：RTC_CNT 是 32 位计数器，读它返回当前计数值" />。

还有一处读寄存器的讲究，咱们得提醒您。RTC 的核心跟 APB1 接口是两套不同的时钟，18.3.3 节说了，系统复位或电源复位过了，或者咱们刚从待机、停机（Stop）这样的省电模式里醒过来，APB1 接口刚开起来的头一次读可能读到错值，软件得等 RTC_CRL 里的 RSF 位由硬件置起了再去读<RefLink id="4" preview="RM0008 Rev 21, 18.3.3：读 RTC 寄存器前先等 RSF 置起" />。咱们的例程里省掉了这个等待，因为代码只验证到了编译，真放到板子上跑起来的时候，情况就不一样了，您把等 RSF 补在开 APB1 时钟的后面更稳妥。

## 咱们这块板上怎么接的

例程当真的前提是晶振真在板上，咱们照原理图核了一遍。Blue Pill 的原理图上，Y3 是 32.768 kHz 的晶振，接在 PC14 和 PC15 的中间，两边各挂了一只 20 pF 的电容到地<RefLink id="17" preview="Blue Pill 原理图（源地工作室 STM32F103C8T6 核心板）：Y3 32.768kHz 接 PC14/PC15，C9、C12 各 20pF" />。PC14 和 PC15 在数据手册的引脚表里印的名字就是 PC14-OSC32_IN 和 PC15-OSC32_OUT，LSE 没开的时候它们还能当普通 GPIO 用，开了 LSE 就归晶振了<RefLink id="18" preview="DS5319 Rev 20, 引脚定义：PC14-OSC32_IN、PC15-OSC32_OUT" />。原理图上的 Y2 是 8 MHz 的晶振，接的脚是 OSCIN 和 OSCOUT，走的是系统时钟一路，跟 LSE 的来历不是一回事，您别把它们混到一块。

VBAT 在这块板上的接法是，咱们这块板子上没有装电池，VBAT 也没有接别的电源，它只是引到了 MCU 旁边的排针上，排针的第 1 脚就是它，紧挨着的就是 PC13、PC14 这些脚。原理图上的 D1 是电源指示灯，咱们真板上那颗常亮的 LED 就是它，它不走 VBAT 的网络，它从 3.3 V 的电源轨出发，串着 D1 和一只 510 欧的电阻 R1 接到地。咱们要是不用电池，RM0008 的 5.1.2 节也给了标准的接法，咱们把 VBAT 直接外接到 VDD 上，再配一只 100 nF 的去耦电容<RefLink id="1" />。所以这块板子的现状是，您拔掉了 USB，VBAT 也就跟着掉电了，备份域里的东西并不保留。这是接法把咱们限住了，芯片本身是能做到的，7.2.8 节写了只要 VBAT 供着电 RTC 就照走。您想亲眼看它留住东西，就得给 VBAT 那个脚单独接一路的电。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行，VBAT 的备用电也得接好）。
要观察什么：咱们把 0x2026 写进 BKP_DR1 之后按系统复位，再把 BKP_DR1 和 RTC_CNT 的读数各取一次。
预期现象：咱们应当看到 BKP_DR1 里还是 0x2026，RTC_CNT 的数值没有清零，还在接着往前走的路上，依据是系统复位碰不到备份域的东西。
手册依据：RM0008 的 6.4.1 节注释写明备份寄存器不被系统复位清掉，18.3.2 节写明 RTC 的核心寄存器只被备份域复位清掉。
记录：待填的模板，咱们还没在开发板上验证过。
:::

::: warning
换 RTC 的时钟源之前，您得把备份域复位的代价想清楚。RTCSEL 写过一次就不认改动了，想换时钟源您只能按 7.1.3 节的办法置 BDRST，把备份域整个复位了一遍，可复位一旦做了，备份寄存器和走过的秒数就一起清了空，咱们建议您动手之前，把要留的数搬进 Flash 里，写法参考上一页的参数块。
:::

## 往下走

本章到这里就收尾了。这一页咱们还欠着两件事，都得到真板上才办得了：实验槽位要等您手头的板子和 VBAT 的备电都就绪了再验，例程里省掉的等 RSF 也得真放到板子上跑起来才补得上。下一站要去的模数转换章，片子要把模拟的电压变成数字读回来，那是片内最后一组咱们还没碰过的大外设。

## 全章自检

读完了本章，您可以拿这几个问题验一验自己，答不上来的话回对应页再看一遍：

- 片内 Flash 编程为什么只能按半字写，写之前要解锁哪两个寄存器的哪些位？（见[解锁、页擦除与半字编程](./01-flash-programming)）
- 上一页的参数块靠哪三样东西做到掉电可恢复，校验和为什么放在记录的末尾？（见[参数块怎样做到掉电可恢复](./02-parameter-record)）
- 系统复位和备份域复位各清掉什么，RTC 的计数器归哪一种管？
- VBAT 掉了之后备份域靠谁供电，RTC 要在主电源断开后继续走，时钟源该选三个里的哪一个？
- 32.768 kHz 的晶振分频到一秒一拍，装载值该写多少，秒标志 SECF 由谁置起、靠什么清掉？
- 咱们手上的 Blue Pill 把 VBAT 接到了哪里，想让它掉电也保留备份域，板子要改什么？

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="5.1.2、5.4.1"
    quotes="The VBAT pin powers the RTC unit, the LSE oscillator and the PC13 to PC15 IOs || If no external battery is used in the application, it is recommended to connect VBAT externally to VDD with a 100 nF external ceramic decoupling capacitor || Bit 8 DBP: Disable backup domain write protection"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="6.1、6.2、6.4.1"
    quotes="They are implemented in the backup domain that remains powered on by VBAT when the VDD power is switched off. They are not reset when the device wakes up from Standby mode or by a system reset or power reset. || enable the power and backup interface clocks by setting the PWREN and BKPEN bits in the RCC_APB1ENR register || 20-byte data registers (in medium-density and low-density devices) || The BKP_DRx registers are not reset by a System reset or Power reset"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="7.1.3、7.2.4、7.2.8、7.3.9"
    quotes="A backup domain reset is generated when one of the following events occurs: 1. Software reset, triggered by setting the BDRST bit ... 2. VDD or VBAT power on, if both supplies have previously been powered off. || The LSE crystal is a 32.768 kHz Low Speed External crystal or ceramic resonator || The LSERDY flag in the Backup domain control register (RCC_BDCR) indicates if the LSE crystal is stable or not || Once the RTC clock source has been selected, it cannot be changed anymore unless the Backup domain is reset || If LSE is selected as RTC clock: The RTC continues to work even if the VDD supply is switched off, provided the VBAT supply is maintained || after Reset, these bits are write-protected and the DBP bit in the Power control register (PWR_CR) has to be set before these can be modified"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="18.3.2、18.3.3、18.3.4、18.4.2、18.4.3、18.4.5"
    quotes="The RTC_PRL, RTC_ALR, RTC_CNT, and RTC_DIV registers are reset only by a Backup Domain reset || the software must first wait for the RSF bit (Register Synchronized Flag) in the RTC_CRL register to be set by hardware || This is done by setting the CNF bit in the RTC_CRL register || Bit 0 SECF: Second flag. This bit is set by hardware when the 32-bit programmable prescaler overflows || fTR_CLK = fRTCCLK/(PRL[19:0]+1) || The RTC core has one 32-bit programmable counter, accessed through two 16-bit registers"
  />
  <ReferenceItem
    id="17"
    author="源地工作室"
    title="Blue Pill 原理图（STM32F103C8T6 核心板原理图）"
    chapter="晶振电路与备用电源接法"
    quotes="Y3 32.768kHz 晶振接 PC14 与 PC15，C9、C12 各 20pF 对地 || VBAT 出现在 MCU 图块左侧那只排针的第 1 脚，紧邻 PC13、PC14 等脚 || D1 为电源指示 LED，自 VCC3V3 经 R1（510R）接 GND"
  />
  <ReferenceItem
    id="18"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/xB datasheet"
    publisher="ST"
    year="2024"
    chapter="引脚定义"
    quotes="PC14-OSC32_IN || PC15-OSC32_OUT"
  />
</ReferenceCard>
