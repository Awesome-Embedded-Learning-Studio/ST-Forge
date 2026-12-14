---
title: 一次节拍的全程：从 HAL_InitTick 到 HAL_Delay
description: 模板工程里 HAL_Delay(1000) 的每一毫秒从哪里来：起拍、时钟改了以后的重起、重装值的算法、中断里的加一，还有延时函数在比的数。
chapter: 4
order: 2
tags:
  - blue-pill
  - cortex-m3
  - systick
difficulty: intermediate
---

# 一次节拍的全程：从 HAL_InitTick 到 HAL_Delay

[上一页](./01-registers)把 SysTick 的四个寄存器一个个认完了，它留下的几个问题咱们这一页接着答。0x0F 这个级别咱们要找到它的宏出身，`uwTick` 这个变量咱们要看清是谁在动它。这一页把模板工程的毫秒延时从头走到尾，`main` 里写下的 `HAL_Delay(1000)` 让灯恰好一秒翻一次面，咱们按起拍、算重装值、中断里加一、时钟改了重起、延时比较五段来答，每一段咱们都拿源码和机器码两头对数，一头读 HAL 和 CMSIS 的源码，另一头咱们拿 objdump（反汇编工具），把黄金模板固件里的这些函数真的翻出来看。

## 全程的路线

咱们把整个链路画在下面，后文的每一段都对得回图里的一个框，最后一节咱们拿开机快照复核全链，它不算图里的框：

```mermaid
flowchart TD
    A[复位, 时钟是 HSI 8 MHz] --> B["main: HAL_Init()"]
    B --> C["HAL_InitTick(TICK_INT_PRIORITY)<br>重装值 = SystemCoreClock / 1000 - 1 = 7999"]
    C --> D["main: SystemClock_Config()"]
    D --> E["HAL_RCC_ClockConfig() 末尾<br>更新 SystemCoreClock, 再调 HAL_InitTick<br>重装值 = 64000 - 1 = 63999"]
    E --> F["主循环: HAL_Delay(1000)<br>空转比较 uwTick"]
    G["SysTick 数到零, 进中断<br>SysTick_Handler"] --> H["HAL_IncTick(): uwTick 加一"]
    H --> F
```

图里 `HAL_InitTick` 出现了两次，固件里它真的被调了两次，为什么，咱们读到“时钟配置完，为什么要重起一次拍”这里就明白了。

## 第一次起拍：HAL_Init

模板的 `main` 开头两行是 `HAL_Init()` 和 `SystemClock_Config()`，节拍的搭设从第一行就开始。`stm32f1xx_hal.c` 里 `HAL_Init` 的正文咱们翻了，它做了开 Flash 预取、配中断分组、起节拍、调 `HAL_MspInit()` 四件事，起拍的就是这一句 `HAL_InitTick(TICK_INT_PRIORITY);`，它上头的注释写着 use systick as time base source，也就是拿 SysTick 当时基的意思。

传进去的 `TICK_INT_PRIORITY` 是模板工程配置文件里的宏，咱们在 `project/0_template/firmware/stm32f1xx_hal_conf.h` 里查到它的取值：

```bash
grep -n "TICK_INT_PRIORITY\|USE_RTOS" project/0_template/firmware/stm32f1xx_hal_conf.h
```

```output
131:#define TICK_INT_PRIORITY 0x0FU /*!< tick interrupt priority */
132:#define USE_RTOS 0U
```

咱们看到它配的是 15，在 Cortex-M3 的四位级别里它是数值最大的一档，至于为什么挑了最不急的一档，您读到延时等待那一段就知道了。固件里这一跳咱们也翻出来看：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_Init
```

```output
08000274 <HAL_Init>:
 8000286:	200f      	movs	r0, #15
 8000288:	f7ff ffcc 	bl	8000224 <HAL_InitTick>
 800028c:	f7ff ffc8 	bl	8000220 <HAL_MspInit>
 8000290:	2000      	movs	r0, #0
 8000292:	bd08      	pop	{r3, pc}
```

咱们看 0x8000286 处的 `movs r0, #15`，15 正是刚才查到的 0x0F，它跟着 `bl` 就递进了 `HAL_InitTick`，源码和机器码对上了，前面的预取与分组几条咱们略去了。

## 重装值怎么算

`HAL_InitTick` 的正文只有一件正事，它把重装值算了出来，再递给下一级的配置函数。源码还是 `stm32f1xx_hal.c` 里的，咱们照样贴出来：

```c
__weak HAL_StatusTypeDef HAL_InitTick(uint32_t TickPriority)
{
  /* Configure the SysTick to have interrupt in 1ms time basis*/
  if (HAL_SYSTICK_Config(SystemCoreClock / (1000U / uwTickFreq)) > 0U)
  {
    return HAL_ERROR;
  }
  ...
}
```

固件里它的真身咱们也翻出来，两级除法算的就是上面那个式子，字面量池里正是三个全局变量的座位：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_InitTick
```

```output
08000224 <HAL_InitTick>:
 8000224:	f44f 737a 	mov.w	r3, #1000	@ 0x3e8
 8000228:	b510      	push	{r4, lr}
 800022a:	490f      	ldr	r1, [pc, #60]	@ (8000268 <HAL_InitTick+0x44>)
 800022c:	4604      	mov	r4, r0
 800022e:	7809      	ldrb	r1, [r1, #0]
 8000230:	4a0e      	ldr	r2, [pc, #56]	@ (800026c <HAL_InitTick+0x48>)
 8000232:	fbb3 f0f1 	udiv	r0, r3, r1
 8000236:	6812      	ldr	r2, [r2, #0]
 8000238:	b082      	sub	sp, #8
 800023a:	fbb2 f0f0 	udiv	r0, r2, r0
 800023e:	f000 f893 	bl	8000368 <HAL_SYSTICK_Config>
 8000242:	b908      	cbnz	r0, 8000248 <HAL_InitTick+0x24>
 8000244:	2c0f      	cmp	r4, #15
 8000246:	d902      	bls.n	800024e <HAL_InitTick+0x2a>
 8000248:	2001      	movs	r0, #1
 800024a:	b002      	add	sp, #8
 800024c:	bd10      	pop	{r4, pc}
 8000266:	bf00      	nop
 8000268:	20000004  	.word	0x20000004
 800026c:	20000000  	.word	0x20000000
 8000270:	20000008  	.word	0x20000008
```

咱们照着读，`udiv r0, r3, r1` 算的是 1000 除以 `uwTickFreq`（`ldrb` 从 0x20000004 取来的那个字节），`udiv r0, r2, r0` 再拿 `SystemCoreClock`（0x20000000 处的整字）除它，商就是递给 `HAL_SYSTICK_Config` 的 ticks。后面的 `cbnz` 和 `cmp r4, #15` 是两级检查，查的是配置成功加级别不越界，级别通过后它还会配 SysTick 中断的级别并把它存进 0x20000008 的 `uwTickPrio`，这几条与字面量池之间的指令咱们略去了。

咱们读这个式子，里面有咱们要认的两个全局变量，声明都在 `stm32f1xx_hal.h` 的开头几十行里，咱们贴过原行：`extern __IO uint32_t uwTick;`、`extern uint32_t uwTickPrio;`、`extern HAL_TickFreqTypeDef uwTickFreq;`（第 59 到 61 行）。`uwTickFreq` 在 `stm32f1xx_hal.c` 里被初始化成了 `HAL_TICK_FREQ_DEFAULT`，也就是 1 的取值，意思就是节拍按 1 kHz 的频率走，咱们换句话说，一毫秒走的是一拍。`SystemCoreClock` 是 CMSIS 定的全局变量，它装着当前主频的赫兹数，`system_stm32f1xx.c` 里它的初值咱们也翻到了：

```output
143:uint32_t SystemCoreClock = 8000000;
```

咱们顺手核对一下背景，复位那一刻芯片跑的是内部 8 MHz 的 HSI，RM0008 在 7.2.2 节里写着这样的话，“The HSI clock signal is generated from an internal 8 MHz RC Oscillator”，变量初值 8000000 咱们拿它跟手册对上了。咱们的第一次重装值就是 8 MHz 除以 1000 减 1，咱们拿 python3 算，顺手把后面要用的 64 MHz 一档也算好：

```bash
cd .dsh/rewrite/scratch/02-from-hal-init-to-delay && python3 reload.py
```

```output
复位后 HSI: SystemCoreClock=8000000, reload=8000 - 1 = 0x1f3f
时钟配置完成后: SystemCoreClock=64000000, reload=64000 - 1 = 0xf9ff
```

为什么减 1，咱们翻手册。PM0056 在讲 STK_LOAD 的小节里给了换算法，它说要拿 SysTick 做周期为 N 个处理器时钟的多拍定时器，RELOAD 就填 N 减 1 的数，手册自己举的例子是周期 100 拍就填 99<RefLink id="2" preview="PM0056 Rev 7, 4.5.2 STK_LOAD：计算 RELOAD 值" />。计数器从重装值一路递减到 0 再回卷重来的，它走过的拍数正好是重装值加 1<RefLink id="1" preview="ARM DDI 0403E.e, B3.3.1 SysTick operation：数到零回卷称 wrapping" />。所以 8 MHz 下要一毫秒，一毫秒是 8000 拍的工夫，咱们算出重装值该是 8000 减 1 等于 7999，咱们把它写成十六进制就是 0x1F3F。

递下来的数由 CMSIS 的 `SysTick_Config` 落进寄存器，`core_cm3.h` 里的正文咱们逐行对过，它开头的检查拿 `ticks - 1` 跟 `SysTick_LOAD_RELOAD_Msk` 比，重装值是 24 位的，塞不下的话它就返回 1 报错，`HAL_InitTick` 返回 `HAL_ERROR` 走的正是它。后面的正文咱们接着念，它写了 LOAD，写了 SysTick 的级别，也写了 VAL 的清零和 CTRL 的三个使能位。HAL 里的 `HAL_SYSTICK_Config` 只包了一层皮，`SysTick_Config` 的正文被内联进了它的函数体，咱们贴固件里的真身来对：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_SYSTICK_Config
```

```output
08000368 <HAL_SYSTICK_Config>:
 8000368:	3801      	subs	r0, #1
 800036a:	f1b0 7f80 	cmp.w	r0, #16777216	@ 0x1000000
 800036e:	d301      	bcc.n	8000374 <HAL_SYSTICK_Config+0xc>
 8000370:	2001      	movs	r0, #1
 8000372:	4770      	bx	lr
 8000374:	f04f 23e0 	mov.w	r3, #3758153728	@ 0xe000e000
 8000378:	2200      	movs	r2, #0
 800037a:	f04f 0cf0 	mov.w	ip, #240	@ 0xf0
 800037e:	2107      	movs	r1, #7
 8000380:	6158      	str	r0, [r3, #20]
 8000382:	4803      	ldr	r0, [pc, #12]	@ (8000390 <HAL_SYSTICK_Config+0x28>)
 8000384:	f880 c023 	strb.w	ip, [r0, #35]	@ 0x23
 8000388:	619a      	str	r2, [r3, #24]
 800038a:	4610      	mov	r0, r2
 800038c:	6119      	str	r1, [r3, #16]
 800038e:	4770      	bx	lr
 8000390:	e000ed00 	.word	0xe000ed00
```

咱们把四条写寄存器的指令挨个翻译给您听。基地址 0xE000E000 上，`str r0, [r3, #20]` 写的是 LOAD 寄存器所在的 0xE000E014，r0 里装的已经是参数 8000 减过 1 的 7999，开头的 `subs r0, #1` 干的就是减这一下。`str r2, [r3, #24]` 写的是 0xE000E018，VAL 由此清了零，上一页说过了，写 VAL 的时候会连 COUNTFLAG 一起清掉。`str r1, [r3, #16]` 写的是 0xE000E010，也就是 CTRL 所在的地址，r1 里装的是 7，咱们逐位对过，它是使能位、中断位、时钟源位的组合，对应上一页认过的 CLKSOURCE、TICKINT、ENABLE。夹在中间的 `strb.w ip, [r0, #35]` 最有意思，它往 0xE000ED00 加 0x23 的地方写了一个字节 0xF0，那是系统处理级别寄存器 SHPR3 里管 SysTick 的字节，高四位装的就是 15 这个级别<RefLink id="3" preview="PM0056 Rev 7, 4.4.8 SHPRx" />。SysTick 是内核自己的异常，它的级别不走外设中断的寄存器，咱们往后自己配外设中断时填 NVIC 寄存器，走的是另一套地址。顺带有一件事咱们在这页自己立题：上一页把校准寄存器 STK_CALIB 认了一遍，那 HAL 拿不拿它当时间基准的问题，咱们就拿刚才两段反汇编查一下。`HAL_SYSTICK_Config` 写过的地址拢共四个，咱们挨个对了都没有 0xE000E01C 的份。`HAL_InitTick` 那边咱们也数过，它碰的全是 SRAM。所以校准寄存器咱们查下来是一次都没沾过。

## 中断里谁在加一

节拍器转起来了，它每毫秒数到零的瞬间，就按排好的异常号 15 申请一次异常，处理函数是模板自己写的 `SysTick_Handler`，里面只写了 `HAL_IncTick();` 一句，咱们反汇编出来看，函数就一行指令的长度：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SysTick_Handler
```

```output
080001cc <SysTick_Handler>:
 80001cc:	f000 b864 	b.w	8000298 <HAL_IncTick>
```

`HAL_IncTick` 的正文和机器码都短，咱们一起看：

```c
__weak void HAL_IncTick(void)
{
  uwTick += uwTickFreq;
}
```

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_IncTick
```

```output
08000298 <HAL_IncTick>:
 8000298:	4a03      	ldr	r2, [pc, #12]	@ (80002a8 <HAL_IncTick+0x10>)
 800029a:	4b04      	ldr	r3, [pc, #16]	@ (80002ac <HAL_IncTick+0x14>)
 800029c:	6811      	ldr	r1, [r2, #0]
 800029e:	781b      	ldrb	r3, [r3, #0]
 80002a0:	440b      	add	r3, r1
 80002a2:	6013      	str	r3, [r2, #0]
 80002a4:	4770      	bx	lr
 80002a6:	bf00      	nop
 80002a8:	2000000c 	.word	0x2000000c
 80002ac:	20000004 	.word	0x20000004
```

`uwTickFreq` 的座位 0x20000004，咱们在内存系统一章的[讲字节访问的页面](../../03-memory/03-memory-physics/04-sram)里认过。`uwTick` 住的 0x2000000C，则是这一页从 `HAL_GetTick` 的字面量池里读出来的（`HAL_IncTick` 的池子里也有它），两个座位中间还隔着 `uwTickPrio` 的 0x20000008。机器码里 `uwTick` 用的是 `ldr` 整字读，`uwTickFreq` 用的是 `ldrb` 单字节读，四字节变量和一字节变量在指令上的差别就这么一点。中断来的每一次，`uwTick` 都按配置好的频率加一，所以咱们可以把 `uwTick` 读成固件开机以来的毫秒数，全软件的钟表都靠它报时。

## 时钟配置完，为什么要重起一次拍

`main` 的第二行 `SystemClock_Config()` 把主频从 8 MHz 抬到 64 MHz，`project/0_template/firmware/system.c` 里咱们选的是 HSI 二分频进 PLL 再十六倍频，AHB 用的一分频，SYSCLK 就落在 64 MHz 了。主频一变的话，麻烦的事就跟着来了。SysTick 的 CTRL 配的时钟源是处理器时钟，主频一变的话，数拍的速度就变了，可 LOAD 里的 7999 还是按 8 MHz 算的。咱们要是就这么算了会怎样？咱们的灯一秒翻八次面，因为 8000 拍在 64 MHz 下只值 125 微秒的工夫，`HAL_Delay(1000)` 实际等的是八分之一秒的工夫。

HAL 的对策就是图里的第二次 `HAL_InitTick`。`HAL_RCC_ClockConfig` 的末尾把两件事连着做，源码咱们贴出来：

```c
  /* Update the SystemCoreClock global variable */
  SystemCoreClock = HAL_RCC_GetSysClockFreq() >> AHBPrescTable[(RCC->CFGR & RCC_CFGR_HPRE) >> RCC_CFGR_HPRE_Pos];

  /* Configure the source of time base considering new system clocks settings*/
  HAL_InitTick(uwTickPrio);

  return HAL_OK;
}
```

内存系统一章留下的那句话，咱们在这里兑现。咱们在那边的[呼吸灯页面](../../03-memory/01-memory-map/05-gdb-poke-led)里算过口径，一次 tick 折的是 64000 个周期，一秒的等待折成指令是六千四百万条。现在您能看见 64000 是怎么来的了，重装值 63999 加上数到零的一拍，加出来的总数正好是 64000。变量按新时钟算好了，64 MHz 配的是一分频，结果还是 64000000，HAL 再拿它把节拍重配了一遍，咱们算出新的重装值是 64000 减 1 等于 63999，咱们把它写成十六进制就是 0xF9FF。咱们在处理器本体一章的[开机快照](../../02-processor/01-programming-model/02-first-snapshot)里读到过 `load` 寄存器的值正是 `0x0000f9ff`，两次独立算出的数对上了，说明整个链路真的在跑。

固件末尾的真身咱们也翻出来看，咱们反汇编 `HAL_RCC_ClockConfig`，末尾的几行是：

```output
 8000b04:	6800      	ldr	r0, [r0, #0]
 8000b06:	6013      	str	r3, [r2, #0]
 8000b08:	f7ff fb8c 	bl	8000224 <HAL_InitTick>
 8000b0c:	2000      	movs	r0, #0
 8000b0e:	e8bd 81f0 	ldmia.w	sp!, {r4, r5, r6, r7, r8, pc}
 8000b44:	20000000 	.word	0x20000000
```

`str r3, [r2, #0]` 往 0x20000000 写了进去，那是 `SystemCoreClock` 在 SRAM 里的座位，紧接着的 `bl HAL_InitTick` 就是重起节拍，中间几条移位查表的指令算的是 AHB 分频后的主频，咱们对着源码数过。

这里还有个次序问题值得咱们记下，`HAL_RCC_ClockConfig` 中段等时钟切换靠的就是旧节拍，超时常量 `CLOCKSWITCH_TIMEOUT_VALUE` 定的值是 5000，机器码里 `movw r5, #5000` 把它递了进去，也就是说旧节拍虽然快了八倍，不过它还活着，超时保护就有数可比了。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，接上调试器读寄存器的读数就行）。
要观察什么：咱们把 system.c 里的 PLLMUL 改成别的倍数重新烧录，读 SYST_RVR（0xE000E014）的新值，再拿 HAL_Delay(1000) 前后的读数，来对一次 uwTick 的走动。
预期现象：咱们推主频改到 48 MHz 时重装值应读回 47999，一秒的等待用量秒表量出来仍接近一秒，因为 HAL_RCC_ClockConfig 是按新主频重配节拍的。
手册依据：PM0056 Rev 7 的 4.5.2 节写了 RELOAD 值的换算法，RM0008 的 7.2 节写了时钟树各档频率。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 延时函数在比什么

一秒钟到底怎么等，咱们走最后一段。`HAL_Delay` 的源码不长，它开头的 `uint32_t tickstart = HAL_GetTick();` 把起始毫秒数记了下来，注释写着 add a freq to guarantee minimum wait 的一句把 `wait += (uint32_t)(uwTickFreq);` 加了上去，剩下的 `while ((HAL_GetTick() - tickstart) < wait)` 循环体是空的，也就是说剩下的工夫全是在空转。固件里它的真身咱们翻出来：
```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_Delay
```

```output
08002bc <HAL_Delay>:
 80002c0:	f7ff fff6 	bl	80002b0 <HAL_GetTick>
 80002c4:	1c63      	adds	r3, r4, #1
 80002c6:	4605      	mov	r5, r0
 80002c8:	d002      	beq.n	80002d0 <HAL_Delay+0x14>
 80002ca:	4b04      	ldr	r3, [pc, #16]	@ (80002dc <HAL_Delay+0x20>)
 80002cc:	781b      	ldrb	r3, [r3, #0]
 80002ce:	441c      	add	r4, r3
 80002d0:	f7ff ffee 	bl	80002b0 <HAL_GetTick>
 80002d4:	1b40      	subs	r0, r0, r5
 80002d6:	42a0      	cmp	r0, r4
 80002d8:	d3fa      	bcc.n	80002d0 <HAL_Delay+0x14>
 80002da:	bd38      	pop	{r3, r4, r5, pc}
```


`HAL_GetTick` 返回的就是 `uwTick`，它的反汇编咱们翻过，就三条有效指令的样子：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_GetTick
```

```output
080002b0 <HAL_GetTick>:
 80002b0:	4b01      	ldr	r3, [pc, #4]	@ (80002b8 <HAL_GetTick+0x8>)
 80002b2:	6818      	ldr	r0, [r3, #0]
 80002b4:	4770      	bx	lr
 80002b6:	bf00      	nop
 80002b8:	2000000c  	.word	0x2000000c
```

第一条 `ldr` 取来 0x2000000C 的座位，第二条 `ldr` 把 `uwTick` 读进了 r0，最后的 `bx lr` 就回来了。延时的骨架是记下起始毫秒数，剩下的工夫全在空转比较，差值到了循环就退出来。这里有两个值得问的写法，咱们替读者问一句为什么。一个是 `wait += uwTickFreq` 把等待下限抬到了毫秒数加一，因为取 `tickstart` 的一瞬，节拍中断可能正好落在取数和进循环的间隙里，咱们传 0 就可能一次都不等就退出来。另一个是 `HAL_GetTick() - tickstart` 用了无符号减法，`uwTick` 数满了会回卷归零，回卷的时候差值一减照样是对的，编译翻出来的 `subs` 加 `bcc`，咱们对过了，正是无符号减法的样子。

级别选 15 的道理也在这里。HAL 的文档里写着一句提醒，要是在外设中断的处理函数里调 `HAL_Delay`，节拍中断的级别必须比它高（数值上更小），否则调用方的中断压着节拍中断，`uwTick` 就不走了，咱们的延时永远等不完。模板把节拍配在最不急的一档，外设中断几乎都能压过它的级别，反过来节拍中断就保住了自己的活路。怎么裁这些次序，异常模型一章[讲抢占级别、子级别与中断控制器寄存器的页面](../01-exception-model/05-priority)已经写过，咱们这里只借它的判断。

## 拿快照收口

整个链路咱们全在电脑上验过了，源码一条一条翻的，反汇编一段一段贴的，重装值两档都是 python3 算的。最后咱们拿处理器本体一章的[开机快照](../../02-processor/01-programming-model/02-first-snapshot)当对数题，模拟器读回的 `load` 0xF9FF、`ctrl` 末三位的 7、`clock` 报的 64 MHz，跟咱们本页算出的第二档重装值、写进 CTRL 的 7、抬上来的主频，三头咱们对下来一个不差。下一页咱们把中断本身当主角，做一次[SysTick 中断的观察记录](./03-observe-one-interrupt)。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    chapter="B3.3.1 SysTick operation"
    quotes="When the counter reaches zero, it reloads the value in SYST_RVR on the next clock edge."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.5.2 SysTick reload value register (STK_LOAD)"
    quotes="To generate a multi-shot timer with a period of N processor clock cycles, use a RELOAD value of N-1. For example, if the SysTick interrupt is required every 100 clock pulses, set RELOAD to 99."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.8 SHPRx、4.5.1 SysTick control and status register (STK_CTRL)"
    quotes="When ENABLE is set to 1, the counter loads the RELOAD value from the LOAD register and then counts down. On reaching 0, it sets the COUNTFLAG to 1 and optionally asserts the SysTick depending on the value of TICKINT."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    chapter="7.2.2 HSI clock"
    quotes="The HSI clock signal is generated from an internal 8 MHz RC Oscillator"
  />
</ReferenceCard>
