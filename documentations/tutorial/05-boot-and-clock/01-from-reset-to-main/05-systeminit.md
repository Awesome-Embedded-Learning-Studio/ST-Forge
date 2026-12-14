---
title: SystemInit 做了什么
description: 咱们把上电到 main 之间最后三个角色一次看完，厂商的 SystemInit、C 库的 __libc_init_array，还有一直被 HAL 悄悄读写着的 SystemCoreClock 变量。
chapter: 5
order: 5
tags:
  - blue-pill
  - cortex-m3
  - boot
difficulty: intermediate
---

# SystemInit 做了什么

搬数据的故事，上一页咱们讲完了，这一页咱们把全章剩下的三个人一次收掉。[逐行读启动文件那一页](./03-read-the-startup-file)留过一句空壳的 SystemInit，还欠着一个没展开的 __libc_init_array，[变量初值那一页](./04-initial-values-of-variables)里的 SystemCoreClock 也一直被咱们读来读去，可它的户口咱们还没正式立过。咱们这一页要回答的也是三个问题。厂商的 SystemInit 到底该干些什么，它落到咱们手里为什么成了空壳，SystemCoreClock 又归谁管、什么时机会变。全章的自检，咱们也收在这一页的末尾。

```mermaid
flowchart LR
    A[复位向量] --> B[SystemInit]
    B --> C[搬 .data]
    C --> D[清零 .bss]
    D --> E[__libc_init_array]
    E --> F[main]
```

## SystemInit：职责写在注释里，身子没跟上来

咱们翻开厂商的源码看。system_stm32f1xx.c 里 SystemInit 的函数注释写着三件事，管的是片上 Flash 接口的初始化，PLL 的初始化，还有 SystemCoreClock 变量的更新，可咱们把函数体读完，发现咱们数的三件事连个影子都没有：

```c
void SystemInit (void)
{
#if defined(STM32F100xE) || defined(STM32F101xE) || defined(STM32F101xG) || defined(STM32F103xE) || defined(STM32F103xG)
  #ifdef DATA_IN_ExtSRAM
    SystemInit_ExtMemCtl(); 
  #endif /* DATA_IN_ExtSRAM */
#endif 

  /* Configure the Vector Table location -------------------------------------*/
#if defined(USER_VECT_TAB_ADDRESS)
  SCB->VTOR = VECT_TAB_BASE_ADDRESS | VECT_TAB_OFFSET; /* Vector Table Relocation in Internal SRAM. */
#endif /* USER_VECT_TAB_ADDRESS */
}
```

咱们把函数体整个读下来，能看到的就是条件编译。前一块咱们认得出来，它管的是外部 SRAM 的初始化，只有更大的型号外加 DATA_IN_ExtSRAM 宏才编进来。后一块咱们也见过，它管的是向量表重定位，要咱们亲手定义 USER_VECT_TAB_ADDRESS 才算数。咱们的黄金模板是 STM32F103xB，两块的条件都不满足，所以预处理之后函数体里一条语句都不剩。注释里说的那三件事，Flash 接口和 PLL 的部分归别的型号的条件编译管，SystemCoreClock 的更新则根本没写进这个函数。手里的模板是 ST 给整个 F1 家族用的，注释说的是家族里最全的配置，落到 STM32F103xB 上就只剩下两个空的框架了。

所以咱们反汇编出来的那个空壳并不玄学，源码本来就已经写成了这个样子：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SystemInit
```

```output
080001d0 <SystemInit>:
 80001d0:	4770      	bx	lr
```

咱们看到的就是一条返回指令，别的没有了。那 8 MHz 抬到 64 MHz 的活是谁干的呢，答案是 main 里的第二行 SystemClock_Config，咱们在本页靠后的地方看它怎么动节拍，分频倍频的推导留给时钟一章。厂商留出 SystemInit 的位置，本意是让芯片一睁眼就有一个能用的基础环境，只不过这个家族模板在 F103xB 上决定什么都不动，把自由全留给您了。

## SystemCoreClock：生下来是 8 MHz，往后归三家共管

全章一直被咱们读来读去的那个变量，咱们现在给它立户口。它的家安在 system_stm32f1xx.c 里，咱们看到的定义就一行，旁边的注释把它的身世写全了：

```c
  /* This variable is updated in three ways:
      1) by calling CMSIS function SystemCoreClockUpdate()
      2) by calling HAL API function HAL_RCC_GetHCLKFreq()
      3) each time HAL_RCC_ClockConfig() is called to configure the system clock frequency 
  */
uint32_t SystemCoreClock = 8000000;
```

初值 8000000 不是随手写的，因为复位后 HSI 跑的就是这个频率，stm32f1xx_hal_conf.h 里 `#define HSI_VALUE 8000000U` 给了出处。咱们拿 nm 认一认它在固件里落下的地址：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -w SystemCoreClock
```

```output
20000000 D SystemCoreClock
```

咱们读到的是 0x20000000，SRAM 的第一个字节。它是可读可写的数据，它的值要跟着主频改，所以跟常量住不了一个段。

## SystemCoreClockUpdate：把寄存器读一遍，算回一个频率

注释里的第一条途径是 CMSIS 的 SystemCoreClockUpdate，它的思路咱们直接读源码。它要去看 RCC 的 CFGR 寄存器里 SWS 位（System clock switch status，硬件维护的当前系统时钟来源标记）是什么值，RM0008 在 7.3.2 节里列了全部取值，取值 00 的时候是 HSI，01 对应的是 HSE，10 说的就是 PLL<RefLink id="1" preview="RM0008 Rev 17, 7.3.2 RCC_CFGR：Bits 3:2 SWS，系统时钟切换状态位" />，然后按各自的来源套公式，把算出来的频率写回变量里。来源是 HSI 的时候就取 HSI_VALUE，是 HSE 的时候就取 HSE_VALUE，要是走的 PLL 路，它就再乘上倍频的系数。

这个函数在黄金模板固件里是找不到的，固件里没人调用它的缘故，链接器的 --gc-sections 就把没人用的函数当垃圾收走了。咱们不将就，咱们把模板复制到 scratch 目录里，在 main 添一行 SystemCoreClockUpdate() 的调用，再编译一遍新的固件，它就活下来了：

```bash
cd .dsh/rewrite/scratch/05-systeminit
cmake -S . -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build build -j4
arm-none-eabi-objdump -d --disassemble=SystemCoreClockUpdate build/STM32F1.elf
```

```output
080001d8 <SystemCoreClockUpdate>:
 80001d8:	4a11      	ldr	r2, [pc, #68]	@ (8000220 <SystemCoreClockUpdate+0x48>)
 80001da:	6853      	ldr	r3, [r2, #4]
 80001dc:	f003 030c 	and.w	r3, r3, #12
 80001e0:	2b08      	cmp	r3, #8
 80001e2:	d00a      	beq.n	80001fa <SystemCoreClockUpdate+0x22>
 80001e4:	4b0f      	ldr	r3, [pc, #60]	@ (8000224 <SystemCoreClockUpdate+0x4c>)
 80001e6:	4a0e      	ldr	r2, [pc, #56]	@ (8000220 <SystemCoreClockUpdate+0x48>)
 80001e8:	480f      	ldr	r0, [pc, #60]	@ (8000228 <SystemCoreClockUpdate+0x50>)
 80001ea:	6852      	ldr	r2, [r2, #4]
 80001ec:	490f      	ldr	r1, [pc, #60]	@ (800022c <SystemCoreClockUpdate+0x54>)
 80001ee:	f3c2 1203 	ubfx	r2, r2, #4, #4
 80001f2:	5c82      	ldrb	r2, [r0, r2]
 80001f4:	40d3      	lsrs	r3, r2
 80001f6:	600b      	str	r3, [r1, #0]
 80001f8:	4770      	bx	lr
 80001fa:	6853      	ldr	r3, [r2, #4]
 80001fc:	6851      	ldr	r1, [r2, #4]
 80001fe:	f3c3 4383 	ubfx	r3, r3, #18, #4
 8000202:	03c9      	lsls	r1, r1, #15
 8000204:	f103 0302 	add.w	r3, r3, #2
 8000208:	d506      	bpl.n	8000218 <SystemCoreClockUpdate+0x40>
 800020a:	6852      	ldr	r2, [r2, #4]
 800020c:	0392      	lsls	r2, r2, #14
 800020e:	d403      	bmi.n	8000218 <SystemCoreClockUpdate+0x40>
 8000210:	4a04      	ldr	r2, [pc, #16]	@ (8000224 <SystemCoreClockUpdate+0x4c>)
 8000212:	fb02 f303 	mul.w	r3, r2, r3
 8000216:	e7e6      	b.n	80001e6 <SystemCoreClockUpdate+0xe>
 8000218:	4a05      	ldr	r2, [pc, #20]	@ (8000230 <SystemCoreClockUpdate+0x58>)
 800021a:	fb02 f303 	mul.w	r3, r2, r3
 800021e:	e7e2      	b.n	80001e6 <SystemCoreClockUpdate+0xe>
 8000220:	40021000 	.word	0x40021000
 8000224:	007a1200 	.word	0x007a1200
 8000228:	08000c00 	.word	0x08000c00
 800022c:	20000000 	.word	0x20000000
 8000230:	003d0900 	.word	0x003d0900
```

底下的字面量池把整条算法摆成了地址和常数，咱们对着念一遍。0x40021000 是 RCC 寄存器的基地址，`ldr r3, [r2, #4]` 读的就是 CFGR，`and.w r3, r3, #12` 取出来的正是第 3 到第 2 位的 SWS，`cmp r3, #8` 咱们一眼就认出来，它在问是不是 10 的取值，换句话说当系统时钟的正是 PLL。0x007a1200 咱们换成十进制，得到的 8000000 正是 HSI_VALUE 的值。0x003d0900 代表的 4000000，就是 HSI 二分频时候的基频。0x08000c00 是 AHBPrescTable 的地址，咱们再看 `ubfx`，它把 CFGR 里管 AHB 分频的 HPRE 字段抽出来当索引，咱们跟着这个索引去查 AHBPrescTable，查出来的分频数再用 `lsrs` 右移掉。最后那句 `str r3, [r1, #0]` 咱们单独看，写进去的地址 0x20000000，正是 SystemCoreClock 的家。函数到这里就收工了，您亲手摸过一遍它，往后改了主频忘了它，排查的起点也就有了。

## __libc_init_array：newlib 手册没写，咱们按反汇编讲

启动文件里紧挨着 main 的那一跳是 `bl __libc_init_array`，这个函数来自工具链带的 C 库 newlib。笔者想跟您交个底，咱们把 .refs/newlib_libc.html 整份翻过一遍，里面查不到 __libc_init_array 的条目，官方的手册没给它留页面。那咱们就按本机的反汇编讲，咱们讲的每个动作都有输出对得上：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=__libc_init_array
```

```output
08000b58 <__libc_init_array>:
 8000b58:	b570      	push	{r4, r5, r6, lr}
 8000b5a:	2600      	movs	r6, #0
 8000b5c:	4c0c      	ldr	r4, [pc, #48]	@ (8000b90 <__libc_init_array+0x38>)
 8000b5e:	4b0d      	ldr	r3, [pc, #52]	@ (8000b94 <__libc_init_array+0x3c>)
 8000b60:	1b1d      	subs	r5, r3, r4
 8000b62:	ebb6 0fa5 	cmp.w	r6, r5, asr #2
 8000b66:	d109      	bne.n	8000b7c <__libc_init_array+0x24>
 8000b68:	2600      	movs	r6, #0
 8000b6a:	f7ff fb2d 	bl	80001c8 <_init>
 8000b6e:	4c0a      	ldr	r4, [pc, #40]	@ (8000b98 <__libc_init_array+0x40>)
 8000b70:	4b0a      	ldr	r3, [pc, #40]	@ (8000b9c <__libc_init_array+0x44>)
 8000b72:	1b1d      	subs	r5, r3, r4
 8000b74:	ebb6 0fa5 	cmp.w	r6, r5, asr #2
 8000b78:	d105      	bne.n	8000b86 <__libc_init_array+0x2e>
 8000b7a:	bd70      	pop	{r4, r5, r6, pc}
 8000b7c:	f854 3b04 	ldr.w	r3, [r4], #4
 8000b80:	4798      	blx	r3
 8000b82:	3601      	adds	r6, #1
 8000b84:	e7ed      	b.n	8000b62 <__libc_init_array+0xa>
 8000b86:	f854 3b04 	ldr.w	r3, [r4], #4
 8000b8a:	4798      	blx	r3
 8000b8c:	3601      	adds	r6, #1
 8000b8e:	e7f1      	b.n	8000b74 <__libc_init_array+0x1c>
 8000b90:	08000bc4 	.word	0x08000bc4
 8000b94:	08000bc4 	.word	0x08000bc4
 8000b98:	08000bc4 	.word	0x08000bc4
 8000b9c:	08000bc4 	.word	0x08000bc4
```

结构是两轮一模一样的循环，中间还夹着一处 `bl _init` 的调用。每轮循环咱们看它拿两个表的首尾地址相减，把相差的值除以 4，数出来的就是条目数，然后挨个取出函数的地址，交给 `blx` 一条条地去调用。头一轮走的是 preinit_array 表，中间那下 _init 在黄金模板自带的 firmware/system.c 里只是一个空的 `void _init() {}`，这个文件跟前文一直讲的 system_stm32f1xx.c 是两个不同的文件，咱们把话说在前头，免得您照着名字找错文件。后一轮走的则是 init_array 表。这些表本来就是给带初始化属性的函数和 C++ 全局对象排队用的，链接脚本用 KEEP 的写法把它们圈住，--gc-sections 的垃圾回收就收不走它们。咱们这个纯 C 的固件里表是空的，咱们拿 nm 一查就能对上：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -i "preinit\|init_array"
```

```output
08000bc4 t __init_array_end
08000bc4 t __init_array_start
08000b58 T __libc_init_array
08000bc4 t __preinit_array_end
08000bc4 t __preinit_array_start
```

四个符号挤在同一个地址 0x08000bc4 上，首尾相接就说明表是空的，两个计数值都是零的读数摆在这里，所以两轮循环一次都不进，函数是从 push 的入口进去，再从 pop 的出口出来的。C 项目里它常常就是这么一趟空转，不过的话您哪天写了带 `__attribute__((constructor))` 的函数，或者干脆切到了 C++，那些代码就是从表里获得执行机会的，空转的机制省不得。

## main 的头两行：节拍按 8 MHz 起步，到 64 MHz 再重来

到了 main，头两行咱们读到的是 `HAL_Init();` 和 `SystemClock_Config();`，这个顺序咱们不能换，换了的话，一个容易漏的事实就被盖住了。HAL_Init 的里面有一句 `HAL_InitTick(TICK_INT_PRIORITY)`，它拿 SystemCoreClock 除以 1000 去算 SysTick 的重装值：

```c
  /* Configure the SysTick to have interrupt in 1ms time basis*/
  if (HAL_SYSTICK_Config(SystemCoreClock / (1000U / uwTickFreq)) > 0U)
```

此刻的 SystemCoreClock 还是初值 8000000，所以算出来的重装值是 7999，节拍是按 8 MHz 配的。第二行的 SystemClock_Config 调 HAL_RCC_ClockConfig，咱们翻 stm32f1xx_hal_rcc.c 的函数末尾，看见它做完分频配置之后干了俩动作：

```c
  /* Update the SystemCoreClock global variable */
  SystemCoreClock = HAL_RCC_GetSysClockFreq() >> AHBPrescTable[(RCC->CFGR & RCC_CFGR_HPRE) >> RCC_CFGR_HPRE_Pos];

  /* Configure the source of time base considering new system clocks settings*/
  HAL_InitTick(uwTickPrio);
```

头一句正是变量三条更新途径里的第三条，64 MHz 除以一分频后的结果写回 SystemCoreClock。第二句把 HAL_InitTick 又调了一遍，节拍就按 64 MHz 重新配了一轮，重装值也就换成了 63999。也就是说第一次起节拍的时候芯片还跑在 8 MHz 上，等您换到 64 MHz，节拍才被 HAL 原地重配。要是中间那一步没来这一下的话，7999 的旧重装值就留在寄存器里，HAL_Delay 的一秒也就只剩八分之一秒了。整条链的全程，异常与中断一章的[从 HAL_Init 到 HAL_Delay 那一页](../../04-exceptions/02-systick/02-from-hal-init-to-delay)拿反汇编和寄存器读数逐段走过，咱们这里把它归到变量名下，户口就算齐了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读内存就行了）。
要观察什么：时钟配置跑完之后，咱们在调试器里读地址 0x20000000 的四个字节，因为那是 SystemCoreClock 的家。
预期现象：咱们应当读回十六进制的 3d09000，也就是十进制的 64000000，理由是这样的，HAL_RCC_ClockConfig 的末尾把新主频写回了这个变量。
手册依据：RM0008 的 7.2.2 节写 HSI 是 8 MHz，7.3.2 节写的 SWS 位反映当前系统时钟来源，变量的初值与更新逻辑在 system_stm32f1xx.c 里。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 全章自检

从复位到 main 的整段路，咱们走到了出口，验证范围也该给您列清楚，免得哪些是看过的、哪些是推的混在一起。复位取值与向量那部分查的是 PM0056 和 RM0008 的原文。三种启动模式除了手册，还靠咱们在 BOOT 跳线上的观察记录。启动文件的逐行解读对应 gcc 模板的源码，反汇编是黄金模板固件真跑出来的。三个变量的地址来自 scratch 目录里真编译的变体固件。本页的 SystemInit、__libc_init_array 反汇编来自黄金模板固件，SystemCoreClockUpdate 的反汇编来自 scratch 里添了一行调用的变体，三段输出咱们都贴了原样命令。

还有一块是咱们在电脑上看不到的，时钟配置真跑起来之后各路时钟的实际频率、节拍中断进没进，这些就得咱们上开发板读寄存器，本章各页里留的实验槽位等着您来填。下一站咱们进时钟树，正面回答 SystemClock_Config 里那一串分频倍频参数是怎么从 8 MHz 的 HSI 推到 64 MHz 的，具体推法在时钟树一章的 [PLL 倍频与系统时钟切换那一页](../02-clock-tree/02-pll-and-sysclk)里逐行拆给您看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="7.3.2"
    quotes="Bits 3:2 SWS: System clock switch status. Set and cleared by hardware to indicate which clock source is used as system clock. 00: HSI oscillator used as system clock, 01: HSE oscillator used as system clock, 10: PLL used as system clock"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="7.2.2"
    quotes="The HSI clock signal is generated from an internal 8 MHz RC Oscillator"
  />
</ReferenceCard>
