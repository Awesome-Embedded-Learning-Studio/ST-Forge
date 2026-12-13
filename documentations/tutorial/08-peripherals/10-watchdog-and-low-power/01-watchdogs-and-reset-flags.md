---
title: 两个看门狗与复位标志
description: 咱们把独立看门狗（IWDG）和窗口看门狗（WWDG）讲明白：程序卡死以后谁来救，两只狗的脾气差在哪，复位以后怎么从 RCC_CSR 查出上一次是谁复的位。
chapter: 8
order: 1
tags:
  - blue-pill
  - power
difficulty: intermediate
---

# 两个看门狗与复位标志

咱们在外设站数定时器名单的那一页留过一句尾巴，说两只看门狗各管各的一摊，当时咱们没有展开，它的链接在[定时器名单那一页](../03-timers/01-timer-family)里。本章是外设站的选读章，您把必读的五站走完之后，跳过它也不耽误您的主线。这一页咱们要正面回答三个问题，它们是：谁来救卡死的程序，两只狗的差别在哪，复位以后咱们怎么查上一次的复位原因。

“卡死”具体是什么样子，咱们说一说。您写的主循环是 `while (1)` 加一堆函数调用，要是哪一行等一个永远不会来的应答，或者指针指飞了、跳进数据区当指令执行，程序就停在那里不动了，电流还在走自己的路，LED 也停在了半路，串口就没了输出。程序卡成了这样，芯片自己是救不回来的，所以 ST 在芯片里放了两只专门的倒计时器，您得隔一段时间喂它一次，要是您没喂到，它就数到头了，数到头了就把整颗芯片复位。咱们管这个动作叫喂狗，喂的是独立看门狗（IWDG）还是窗口看门狗（WWDG），咱们下面挨个讲。

## 独立看门狗：LSI 供钟的那只

IWDG 的钟不来自主时钟树。它的钟源是芯片内部独立的低速 RC 振荡器（LSI），咱们查数据手册 DS5319（ST 给 F103x8/xB 写的数据手册）的表 25，它的典型值是 40 kHz，实际的频率会在 30 kHz 到 60 kHz 之间浮动<RefLink id="1" preview="DS5319 Rev 20, Table 25 LSI oscillator characteristics：fLSI 典型 40 kHz，范围 30 到 60 kHz" /><RefLink id="2" preview="RM0008 Rev 21, 19.1 IWDG introduction：IWDG 由独立的 LSI 供钟，主时钟失效它也照跑" />。独立供钟是它的名字里带的“独立”两个字的来历，也是它最大的本事，就算主时钟出了事、程序把 PLL 配坏了，它也照样在数自己的数。RM0008（ST 给 F103 全家族写的参考手册）还写明了 IWDG 住在 VDD 电压域里，进了 Stop 或 Standby 低功耗模式它也照跑<RefLink id="2" />。

它的工作方式很直白。咱们往键值寄存器 IWDG_KR 写入 0xCCCC，狗就启动了，12 位的倒计时计数器从复位值 0xFFF 开始往下数，数到了 0x000 就产生一次 IWDG 复位。咱们往同一个寄存器写入 0xAAAA，重装值寄存器 IWDG_RLR 里的数就重新装进了计数器，复位就不发生了<RefLink id="2" preview="RM0008 Rev 21, 19.3 IWDG functional description：写 0xCCCC 启动，写 0xAAAA 重装" />。狗一旦启动了就关不掉，咱们能做的只剩喂它了，19.3 节的功能描述和 HAL 的源码注释里都写明了这一点。

咱们由预分频和重装值一起把超时定出来。40 kHz 的 LSI 过了预分频器 IWDG_PR 再到计数器，IWDG_PR 的分档从 /4 到 /256，RM0008 的表 96 把每档的最短最长超时都列了。咱们拿手头这套配置算一遍：预分频取 /64，喂狗的钟就是 40000 / 64 = 625 Hz，重装值咱们写 625，算出来的超时就是 625 / 625 = 1 秒。数字是好记的，代价是 LSI 本身带着 30 到 60 kHz 的浮动，所以这 1 秒是“标称 1 秒”，实际的落点在 0.67 到 1.33 秒之间哪个数都可能，要精确计时的话咱们得另外想办法，看门狗管的是把停摆的程序拉回复位，计时精度是不归它管的<RefLink id="2" preview="RM0008 Rev 21, 表 96：40 kHz 下 /64 档超时 1.6 到 6553.6 ms；DS5319 表 25：LSI 30 到 60 kHz" />。

这里还有一道机关要请您记着。IWDG_PR 和 IWDG_RLR 是写保护的寄存器。咱们想改它们的话，得往 IWDG_KR 的键值口写入 0x5555 解锁，中间插进来一次别的键值（比如顺手喂了个狗），锁就重新合上了。改完了之后，硬件要花最多 5 个 LSI 拍把新的值搬进 VDD 电压域，搬动期间 IWDG_SR 里的 PVU（预分频值还在更新）或 RVU（重装值还在更新）位是 1，此时读 PR 和 RLR 读到的不保证是新值<RefLink id="2" preview="RM0008 Rev 21, 19.3.2 Register access protection 与 19.4.4 IWDG_SR：0x5555 解锁，PVU/RVU 表示更新进行中" />。

## 窗口看门狗：掐着点喂的那只

WWDG 的钟来自 APB1 总线，它拿 PCLK1（APB1 上的外设时钟）除一个固定的 4096，再过一档可编程的预分频 WDGTB（/1 到 /8），喂的是一只 7 位的倒计时计数器<RefLink id="3" preview="RM0008 Rev 21, 20.3 WWDG functional description 与 20.6.2 WWDG_CFR：PCLK1 除 4096 再分频，7 位计数器" />。它出复位的条件有两个，都比 IWDG 的严。计数器从 0x40 滚到 0x3F（T6 位清零）的那一刻就出了复位。反过来的话，要是程序喂得太勤快了，计数器还比窗口值 W[6:0] 大的时候就去重装，WWDG 的复位也照给不误<RefLink id="3" preview="RM0008 Rev 21, 20.1 与 20.2：低于 0x40 复位，窗口外重装也复位" />。所以喂狗的动作必须落在窗口里，咱们喂狗不能晚过 0x40，也不能早过窗口的值，“窗口”两个字的来历就在这里。

它管的是另一种故障。IWDG 兜的是“彻底死了”的底，WWDG 查的是“活着但节奏乱了”。咱们本该每 20 毫秒跑完一圈主循环，哪天程序跑到 80 毫秒才来喂了狗，WWDG 按窗口的规则出了复位。要求反应时间精确的场合用它，因为它的钟是 PCLK1，频率是准的<RefLink id="2" preview="RM0008 Rev 21, 19.1：IWDG 适合完全独立于主程序、计时精度要求低的场合，WWDG 适合要在精确时间窗内反应的场合" />。

超时的算式是这样的，咱们从 RM0008 的 20.4 节把它搬了出来：

```
tWWDG = tPCLK1 × 4096 × 2^WDGTB × (T[5:0] + 1)
```

咱们按本工程的时钟树算一遍给您看。APB1 走的是 32 MHz，WDGTB 档咱们取 /8，一个计数拍就是 4096 × 8 拍落在 32 MHz 上的 1.024 ms。计数器写 0x7F 的话（T[5:0] = 63），它的路是从 0x7F 滚到 0x40，您数一数一共 64 拍，咱们算下来约 65.5 ms。窗口值 W 写得越接近计数器的初值，留给喂狗的时间段就越窄。它数到 0x40 的时候还能提前喊一声，咱们开了 EWI（提前唤醒中断）位的话，狗还没到出复位的时候，程序就抢到了一次救数据的机会了<RefLink id="3" preview="RM0008 Rev 21, 20.4 与 20.3：超时公式、EWI 在计数器到 0x40 时触发" />。

咱们把两只狗摆在一起，对出来的是下面的表：

| | IWDG | WWDG |
| --- | --- | --- |
| 钟源 | 独立 LSI，典型 40 kHz | APB1（本工程 32 MHz） |
| 主时钟坏了还数不数 | 数 | 不数，跟着 APB1 停 |
| 出复位的条件 | 计数器数到 0 | 晚过 0x40，或早过窗口值重装 |
| 能不能中途关 | 启动后关不掉 | 启动后关不掉，只能复位清 |
| 计时精度 | 差（LSI 浮动 30 到 60 kHz） | 好（PCLK1 派生） |

## 复位以后，查 RCC_CSR 知道上次是谁干的

芯片复位的原因不止看门狗一种。RM0008 的 7.1.1 节列了五种系统复位来源，咱们数给您：NRST 引脚拉低、WWDG 数到头、IWDG 数到头、软件写 SYSRESETREQ、低功耗管理复位，复位源可以查 RCC 里 CSR 寄存器的标志位来分辨<RefLink id="4" preview="RM0008 Rev 21, 7.1.1 System reset：五种来源，复位源查 RCC_CSR" />。咱们在[启动站讲复位的那一页](../../05-boot-and-clock/01-from-reset-to-main/01-what-reset-sets)说过，系统复位有一个重要的例外，RCC_CSR 里的复位标志不跟着清零，只有上电复位才把它们的值清掉。这就是查询的根据，芯片替咱们记着上一次是怎么没的，这笔记录就一直留到了软件来清的那一刻。

六个名字咱们在启动站讲复位的那一页已经认过一遍了，这里值得新说的只有它们在寄存器里的排位：CSR 的高六位从 31 位到 26 位依次是 LPWRRSTF、WWDGRSTF、IWDGRSTF、SFTRSTF、PORRSTF、PINRSTF，谁复的位谁置 1。第 24 位的 RMVF 是清除开关，咱们往它写 1，六个标志就一起清零了<RefLink id="4" preview="RM0008 Rev 21, 7.3.10 RCC_CSR：六个复位标志加 RMVF 清除位" />。

咱们在电脑上验过一遍启动代码会不会顺手清掉这些标志，对象是黄金模板固件里的 HAL_Init。咱们让探针脚本反汇编它：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_Init
```

```output
08000274 <HAL_Init>:
 8000274:	4a07      	ldr	r2, [pc, #28]	@ (8000294 <HAL_Init+0x20>)
 8000276:	b508      	push	{r3, lr}
 8000278:	6813      	ldr	r3, [r2, #0]
 800027a:	2003      	movs	r0, #3
 800027c:	f043 0310 	orr.w	r3, r3, #16
 8000280:	6013      	str	r3, [r2, #0]
 8000282:	f000 f82d 	bl	80002e0 <HAL_NVIC_SetPriorityGrouping>
 8000286:	200f      	movs	r0, #15
 8000288:	f7ff ffcc 	bl	8000224 <HAL_InitTick>
 800028c:	f7ff ffc8 	bl	8000220 <HAL_MspInit>
 8000290:	2000      	movs	r0, #0
 8000292:	bd08      	pop	{r3, pc}
 8000294:	40022000 	.word	0x40022000
```

读法咱们给您。末尾那个字面量 0x40022000 是 Flash 接口的基地址，头三条指令读它 0 偏移的 ACR 寄存器，把第 4 位的预取使能或进去再写回。启动站的 [SystemInit 那一页](../../05-boot-and-clock/01-from-reset-to-main/05-systeminit)咱们发现它在 F103xB 上是个空壳，咱们一条语句都数不出来，真正动手配置硬件的原来是这里的 HAL_Init，它干的头一件事就是写 Flash 接口的 ACR。剩下的三跳各有各的去处。头一跳是 NVIC 的中断分组，跟着的是 SysTick 节拍，末一跳是空的 MspInit。整个函数没碰过 RCC（0x40021000）的一个字节，也没写过 CSR 里的 RMVF 位。所以 main 一进来的时候，CSR 里的复位标志还是上一次复位留下的现场，咱们读原因的动作得排在清标志的前面。

```mermaid
flowchart LR
    A[复位发生] --> B[RCC_CSR 置起对应的标志位]
    B --> C[main 开头读 CSR]
    C --> D{查到谁置的 1}
    D --> E[按原因处理，比如记日志或换启动姿势]
    E --> F[写 RMVF 清标志]
    F --> G[正常跑，记得按时喂狗]
```

## 电脑上真跑过的例子

咱们照这套机制写了一个小程序，放在了 `.dsh/rewrite/scratch/01-watchdogs-and-reset-flags/` 目录里，寄存器级的写法。main 一进来咱们就读复位标志，读完了才清。读完看上一次是谁复的位：要是独立看门狗咬的，说明主循环是卡死过的，那一路咱们只把 IWDG 开起来。要是上一次是别的复位或者头一回上电，两只狗是一起开的。主循环里咱们慢悠悠地喂 IWDG：

```c
#include "stm32f1xx.h"

void _init(void) {}

/* 上一次复位的原因，CSR 里的标志位，main 一进来就该读 */
static uint32_t reset_cause(void)
{
  return RCC->CSR;
}

/* 读完了就清掉，下一次复位才不会被上一次的旧标志干扰 */
static void reset_cause_clear(void)
{
  RCC->CSR |= RCC_CSR_RMVF;
}

/* 独立看门狗：LSI 40 kHz 预分频 64，数到 0 约 1 秒 */
static void iwdg_start(void)
{
  IWDG->KR = 0x5555;             /* 开锁，允许写 PR 和 RLR */
  IWDG->PR = 4;                  /* 预分频 /64，喂狗钟 625 Hz */
  IWDG->RLR = 625;               /* 625 个计数约 1 秒 */
  IWDG->KR = 0xCCCC;             /* 启动，此后关不掉，只能喂 */
}

static void iwdg_feed(void)
{
  IWDG->KR = 0xAAAA;             /* 重装 RLR，狗就不咬 */
}

/* 窗口看门狗：APB1 32 MHz，WDGTB=8，计 0x7F 到 0x40 约 64 拍 */
static void wwdg_start(void)
{
  WWDG->CFR = WWDG_CFR_WDGTB | (0x50 & WWDG_CFR_W);  /* 预分频 8，窗口 0x50 */
  WWDG->CR = WWDG_CR_WDGA | 0x7F;                    /* 写 WDGA 启动，T6 必须同时置 1 */
  WWDG->CFR |= WWDG_CFR_EWI;
}

int main(void)
{
  uint32_t flags = reset_cause();
  (void)flags;
  reset_cause_clear();

  if (flags & RCC_CSR_IWDGRSTF) {
    /* 上一次是独立看门狗复位的：主循环卡死过，这里记日志 */
    iwdg_start();
  } else {
    iwdg_start();
    wwdg_start();
  }

  while (1) {
    for (volatile uint32_t i = 0; i < 200000; ++i) { }
    iwdg_feed();
  }
}
```

编译和链接咱们真跑过，源码放在了 `.dsh/rewrite/scratch/01-watchdogs-and-reset-flags/` 里，咱们把跑过的命令与结果贴在下面：

```bash
cd /home/charliechen/ST-forge
S=.dsh/rewrite/scratch/01-watchdogs-and-reset-flags
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -Wall -Wextra \
  -DUSE_HAL_DRIVER -DSTM32F103xB \
  -I third_party/STM32CubeF1/Drivers/CMSIS/Include \
  -I third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
  -I third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Inc \
  -I .dsh/rewrite/firmware/0_template/firmware \
  -c $S/main.c -o $S/main.o
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c $S/startup_stm32f103xb.s -o $S/startup.o
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -DUSE_HAL_DRIVER -DSTM32F103xB \
  -I third_party/STM32CubeF1/Drivers/CMSIS/Include \
  -I third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
  -I third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Inc \
  -I .dsh/rewrite/firmware/0_template/firmware \
  -c third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/system_stm32f1xx.c \
  -o $S/system.o
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -nostartfiles \
  -T $S/STM32F103C8TX_FLASH.ld $S/main.o $S/startup.o $S/system.o -o $S/wdg.elf \
  --specs=nano.specs --specs=nosys.specs
arm-none-eabi-size $S/wdg.elf
```

```output
   text	   data	    bss	    dec	    hex	filename
    704	      4	      0	    708	    2c4	.dsh/rewrite/scratch/01-watchdogs-and-reset-flags/wdg.elf
```

咱们反汇编了 main，寄存器写入是不是按手册说的顺序落下去的，相关几行咱们原样贴给您（`arm-none-eabi-objdump -d wdg.elf` 的输出节选）：

```output
 8000114:	6a59      	ldr	r1, [r3, #36]	@ 0x24
 800011a:	f042 7280 	orr.w	r2, r2, #16777216	@ 0x1000000
 800011e:	625a      	str	r2, [r3, #36]	@ 0x24
 8000136:	601c      	str	r4, [r3, #0]
 8000138:	6058      	str	r0, [r3, #4]
 800013a:	6099      	str	r1, [r3, #8]
 800013c:	601a      	str	r2, [r3, #0]
 800015c:	6008      	str	r0, [r1, #0]
 8000182:	6058      	str	r0, [r3, #4]
 8000184:	6019      	str	r1, [r3, #0]
 8000198:	40003000 	.word	0x40003000
 800019c:	40002c00 	.word	0x40002c00
```

读法咱们给您。r3 里装的是 0x40021000（RCC 的基地址），偏移 0x24 对的就是 CSR，第一行读了它，第二行把 0x01000000（RMVF 位）或了进去，写回的动作落在第三行，清标志靠的就是这三行（完整清单里 8000116 还有一次为读改写做的读入，节选把它略掉了）。接下来四行的 r3 已被换成了 0x40003000（IWDG 的基地址），咱们依序写 0x5555 开锁、PR 写 4（/64 档）、RLR 写 625、KR 写 0xCCCC 启动，正是解锁加配置加启动的手册顺序。主循环里的 0x800015c，r0 已装了 0xAAAA，r1 装着 IWDG 的基地址，咱们喂狗的动作就是 `str r0, [r1, #0]` 这一写。末尾两行是链接器填的字面量池，WWDG 的 0x40002c00 也在里面，`wwdg_start` 用 0x40002c00 这个地址写了 CFR 和 CR。

## 板上等您来验的：不喂狗，看它几秒复位

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，用 LED 的闪烁和调试器的寄存器读数就行）。
要观察什么：咱们把例子的 IWDG 开起来，把主循环里的 `iwdg_feed()` 注释掉，数一数 LED 停止闪烁到板子重启之间的间隔。
预期现象：咱们应当看到约 1 秒一次的重启，LSI 的浮动让实测落在 0.67 到 1.33 秒之间，重启之后咱们读 RCC_CSR，IWDGRSTF 的位上应当是 1，理由是手册里的复位与标志条文。
手册依据：RM0008 Rev 21 的 19.3 节、表 96 与 7.3.10 节。
记录：待填的模板，咱们还没在开发板上验证过。
:::

低功耗那半边的故事，咱们留在下一页，[睡眠、停止与待机](./02-sleep-stop-standby)讲芯片怎么省电，也讲了三档模式和今天的看门狗怎么互相牵扯。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/xB datasheet"
    publisher="ST"
    year="Rev 20"
    chapter="Table 25 LSI oscillator characteristics"
    quotes="fLSI min 30 kHz / typ 40 kHz / max 60 kHz"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="19.1, 19.3, 19.3.2, 19.4.1, 19.4.4, Table 96"
    quotes="The independent watchdog (IWDG) is clocked by its own dedicated low-speed clock (LSI) and thus stays active even if the main clock fails. || The watchdog function is implemented in the VDD voltage domain, still functional in Stop and Standby modes. || When the independent watchdog is started by writing the value 0xCCCC in the Key register (IWDG_KR), the counter starts counting down from the reset value of 0xFFF. || Whenever the key value 0xAAAA is written in the IWDG_KR register, the IWDG_RLR value is reloaded in the counter and the watchdog reset is prevented. || To modify them, first write the code 0x5555 in the IWDG_KR register. || Prescaler divider /64: min timeout 1.6 ms, max timeout 6553.6 ms at 40 kHz (LSI)"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="20.1, 20.2, 20.3, 20.4, 20.6.2"
    quotes="Reset (if watchdog activated) when the downcounter value becomes less than 0x40 || Reset (if watchdog activated) if the downcounter is reloaded outside the window || CK Counter Clock (PCLK1 div 4096) || tWWDG = tPCLK1 x 4096 x 2^WDGTB[1:0] x (T[5:0] + 1) || When the downcounter reaches the value 0x40, an EWI interrupt is generated"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx/102xx/103xx/105xx/107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="7.1.1, 7.3.10"
    quotes="The reset source can be identified by checking the reset flags in the Control/Status register, RCC_CSR || Bit 29 IWDGRSTF: Independent watchdog reset flag ... Cleared by writing to the RMVF bit."
  />
</ReferenceCard>
