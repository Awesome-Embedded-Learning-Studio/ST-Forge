---
title: 边沿中断：AFIO 与 EXTI
description: 按键不用轮询也能被看见，让引脚电平一变就进中断，EXTI 的 19 根线怎样从引脚收边沿，AFIO 的重定位寄存器怎样决定每根线听哪个端口的话，16 根 GPIO 线为什么挤在 7 个中断入口里，进了入口又怎样靠挂起寄存器认出真凶，页里拿 HAL 源码和本机反汇编两头对数。
chapter: 8
order: 4
tags:
  - blue-pill
  - gpio
  - interrupt
difficulty: intermediate
---

# 边沿中断：AFIO 与 EXTI

上一页的[轮询与确认式消抖](./03-debounce-state-machine)把按键认准了，可主循环还在原地一圈圈转着读 IDR。咱们这一页换一种等法：引脚电平一变，咱们让硬件主动把处理器叫起来，没人按键的时候主循环可以睡大觉。要做的是这件事，咱们得回答四个问题，外部中断/事件控制器（EXTI 是英文 External interrupt/event controller 的缩写）怎样从一根引脚上抓到边沿，线跟引脚的对应是怎么定的，为什么一组线共用一个中断入口，进了入口又怎样认出这次是哪根线在叫。这四问在手册的框图和寄存器一节里都有现成的答案，咱们拿三样材料来对数，RM0008 的原文是一样，CMSIS 的头文件是一样，本机真跑出来的反汇编又是一样。

## EXTI 全貌：19 个边沿检测器同时值班

控制器长什么样，咱们看 RM0008 的 10.2.2 节，那里画了它的框图，咱们把图里的部件译成一张 mermaid：

```mermaid
flowchart LR
    pin["输入线（19 根）"] --> edge["边沿检测电路"]
    edge -- "上升沿触发选择 RTSR" --> edge
    edge -- "下降沿触发选择 FTSR" --> edge
    edge --> pulse["脉冲发生器"]
    pulse -- "事件屏蔽 EMR" --> evt["事件请求"]
    pulse --> pr["挂起请求寄存器 PR"]
    pr -- "中断屏蔽 IMR" --> nvic["去 NVIC 的 19 根中断线"]
    swier["软件中断事件寄存器 SWIER"] --> pr
```

图里的关键信息有三条，咱们逐条过。头一条说的是边沿检测电路，每根线配了一个，F103 上这样的检测器有 19 个，手册的原话是其余器件 19 个、互联型 20 个，咱们手里的中容量 F103C8 属于 19 个的那批<RefLink id="1" preview="RM0008 Rev 21, 10.2.1：每根线独立选触发与屏蔽，可检测脉宽低于 APB2 时钟周期的外部信号" />。再一条说的是触发条件，上升沿的选择位住在 RTSR，下降沿的选择位住在 FTSR，两样一起选中的做法手册是放行的，前面[机械抖动](./02-bounce)那页引过的就是这段原文。末一条说的是出口，脉冲发生器分了两路出去，走了事件屏蔽寄存器 EMR 的是事件请求，走了挂起寄存器 PR 再经中断屏蔽寄存器 IMR 的是中断请求，后一路才是进 NVIC 的路。

有个数字咱们觉得值得一提。手册是在特性一节说的，边沿检测电路能抓到脉宽低于 APB2 时钟周期的外部信号，细节归数据手册的电气特性一节<RefLink id="1" />。咱们在[机械抖动](./02-bounce)那页算过，72 MHz 的系统里 APB2 一个周期 14 纳秒左右，也就是说比一个总线周期还窄的毛刺都逃不过检测器。它看得太清楚了，这也再次说明消抖是躲不掉的。

还有 3 根线是没在图里占位置的，不过咱们得交代一下。手册的 10.2.5 节写了，16 号线接的是 PVD 的输出，17 号线接的是 RTC 闹钟事件，18 号线接的是 USB 唤醒事件，三根都是跟 GPIO 无关的，咱们这一页只碰 0 到 15 这 16 根<RefLink id="2" preview="RM0008 Rev 21, 10.2.5：16 至 18 号线分别接 PVD、RTC 闹钟、USB 唤醒" />。

## 一根线听哪个端口：AFIO 来分派

问题来了，端口有 GPIOA、GPIOB 一路到 GPIOG 的这么多个，每个端口都有自己的 0 到 15 号引脚，可线只有 16 根的份额，您要是想让 PA0 和 PB0 都接 0 号线，该怎么办。手册的框图（Figure 21）给的办法是按引脚号分组，所有端口的 0 号脚在汇到 0 号线之前都要过一个开关，装这个开关的地方是 AFIO（复用功能输入输出，英文 Alternate function I/O 的缩写），它里面的外部中断配置寄存器管着分派<RefLink id="2" />。

开关的构造写在 AFIO 的寄存器一节里。配置寄存器一共是有四个的，名字从 AFIO_EXTICR1 排到了 AFIO_EXTICR4，每个管了四根线，每根线分到了 4 个位，写 0000 选的是 PAx，0001 选的是 PBx，0010 选的是 PCx，一路排到 0110 选的是 PGx<RefLink id="3" preview="RM0008 Rev 21, 9.4.3：EXTIx[3:0] 四位选端口，复位值 0x0000 即默认 PAx" />。两个推论咱们念给您听。其一是复位值的事，手册写的是 0，您不写这些位的话，16 根线的默认就全是听 A 端口的，咱们想用 PB1 做中断，就得自己到 EXTICR1 里把 1 号线的四位改成 0001。其二是排他的问题，同一号的线只能选一个端口，PA0 接了线，PB0 就进不来了，这是您布板子时要惦记的一条，两个都想要中断的信号，咱们劝您别把它们排在同一个引脚号上。

AFIO 自己也是外设的一员，挂的位置在 APB2 总线上，它的门牌号咱们从 CMSIS 头文件里对：

```c
#define AFIO_BASE             (APB2PERIPH_BASE + 0x00000000UL)
#define EXTI_BASE             (APB2PERIPH_BASE + 0x00000400UL)
```

这两行咱们取自 `third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xe.h` 的第 761、762 行。AFIO 占了 APB2 外设区的起点，EXTI 挨在它后面偏移 0x400 的地方。有了门牌号就得谈时钟，时钟的开关装在 RCC 的 APB2 使能寄存器第 0 位 AFIOEN 里，您写 1 它才给 AFIO 供时钟<RefLink id="4" preview="RM0008 Rev 21, 7.3.7：RCC_APB2ENR 的 AFIOEN 位控制 AFIO 时钟" />。手册在框图一节的脚注里还叮嘱了一句，配置 EXTICR 之前要把 AFIO 的时钟使能了再动手<RefLink id="2" />。咱们在[外设时钟的门那一页](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)讲过的惯例，这里又验了一遍，不开时钟的寄存器是写不进去的。

## 一组线共用一个入口：向量表省出来的位数

线认好了，请求就要往 NVIC 送了。Cortex-M3 的向量表和异常模型，咱们在[向量表那一页](../../04-exceptions/01-exception-model/02-vector-table)已经讲过了，这里只看 F103 给 EXTI 分了哪些号。答案在 CMSIS 头文件的 IRQn_Type 枚举里：

```c
  EXTI0_IRQn                  = 6,      /*!< EXTI Line0 Interrupt                                 */
  EXTI1_IRQn                  = 7,      /*!< EXTI Line1 Interrupt                                 */
  EXTI2_IRQn                  = 8,      /*!< EXTI Line2 Interrupt                                 */
  EXTI3_IRQn                  = 9,      /*!< EXTI Line3 Interrupt                                 */
  EXTI4_IRQn                  = 10,     /*!< EXTI Line4 Interrupt                                 */
  EXTI9_5_IRQn                = 23,     /*!< External Line[9:5] Interrupts                        */
  EXTI15_10_IRQn              = 40,     /*!< External Line[15:10] Interrupts                      */
```

咱们取的是 `stm32f103xe.h` 第 88 到 92、105、122 行。16 根线只分到了 7 个中断号，0 到 4 号线的入口是一人一个，5 到 9 号的五根线合用 EXTI9_5，10 到 15 号的六根线合用 EXTI15_10。为什么这么省？向量表里的每个入口占一个字，够用的号数就不多发，这是芯片设计者在向量表大小跟处理函数数量之间做的交换。代价落在了写处理函数的人身上，合用的入口里您得自己分辨这次是哪根线在叫，咱们在这一页的末尾专门讲怎么认。

启动文件里这些入口的名字都起好了，`startup_stm32f103xb.s` 第 153 行往向量表里写了 `.word EXTI0_IRQHandler`，第 253 到 254 行给它配了弱定义，别名给到了 Default_Handler。弱定义的意思是您不写这个函数，链接器就把默认处理函数给顶上了，您写了就换您的。这件事在黄金模板固件的符号表里看得见，咱们真跑了 nm：

```bash
bash .dsh/rewrite/tools/firmware_probe.sh nm | grep EXTI
```

```output
0800021c W EXTI0_IRQHandler
0800021c W EXTI15_10_IRQHandler
0800021c W EXTI1_IRQHandler
0800021c W EXTI2_IRQHandler
0800021c W EXTI3_IRQHandler
0800021c W EXTI4_IRQHandler
0800021c W EXTI9_5_IRQHandler
```

七个入口全是大写 W 开头的弱符号，地址清一色 0800021c，正是 Default_Handler 的住址。模板固件没写中断的处理函数，所以全都排在默认处理函数那里等着。等下面咱们写了处理函数再跑一次，您会看到符号换了主人。

## 从边沿到入口：寄存器四步走

EXTI 自己的寄存器咱们来认全。CMSIS 给它定的结构体是这样的，取自 `stm32f103xe.h` 的第 380 到 388 行：

```c
typedef struct
{
  __IO uint32_t IMR;
  __IO uint32_t EMR;
  __IO uint32_t RTSR;
  __IO uint32_t FTSR;
  __IO uint32_t SWIER;
  __IO uint32_t PR;
} EXTI_TypeDef;
```

六个成员跟手册 10.3 节列的寄存器一一对应，地址的偏移从 0x00 排到 0x14，每个都是 32 位的宽度，每根线在里头占的位是一位<RefLink id="5" preview="RM0008 Rev 21, 10.3.1 至 10.3.6：IMR、EMR、RTSR、FTSR、SWIER、PR 偏移 0x00 到 0x14" />。咱们配一根按下变低、松开不用管的按键线，要做的事就四件。第一件是选端口的活，咱们往 AFIO_EXTICR 里对应的 4 位写端口号，AFIO 的时钟也得开着。第二件是选边沿的活，按下是下降沿的场合，FTSR 的对应位写 1，RTSR 的对应位保持 0。第三件是放行的活，IMR 的对应位写 1，手册的措辞是写了 1 就算不屏蔽<RefLink id="5" />。第四件在 NVIC 那边打开 EXTI0_IRQn 通道的使能位，抢占级别怎么配咱们在[抢占级别那一页](../../04-exceptions/01-exception-model/05-priority)讲过了，这里就不重复了。

之后的事就归硬件了。您选中的边沿一到，PR 里对应的位自己置了起来，中断请求穿过开着的 IMR 进了 NVIC，NVIC 再按抢占级别把处理器领进向量表指定的入口<RefLink id="5" />。PR 的脾气咱们得记牢，手册写了它的位是 rc_w1 类型，读的话随便读，清零得往对应的位写 1，写 0 是不管用的，而且它的复位值是 undefined<RefLink id="6" preview="RM0008 Rev 21, 10.3.6：PRx 为 rc_w1 类型，写 1 清除，复位值未定义" />。要是忘了写 1 清除会怎么样，中断请求是会一直挂着的，处理函数一退出来就又立刻被放了进去，主循环就饿死在那里了。这是外部中断里最常见的翻车点，咱们把它放在 warning 里说。

::: warning
在您退出外部中断处理函数之前，必须往 EXTI_PR 的对应位写 1，把挂起位清掉了才行。手册 10.3.6 节写明了 rc_w1 的类型，写 1 是清得掉的。不清的话，处理函数退出后请求还挂着的，NVIC 会立刻再放咱们进去一次，程序看起来就像卡死在了中断里。
:::

SWIER 的全名是软件中断事件寄存器，咱们也值得把它认一认，您往某位写 1 就手工把对应线的挂起位置了起来，等于软件自己拉响了一次中断，IMR 开着的话真的会进处理函数<RefLink id="5" />。调中断通路的时候它是个好帮手，咱们不用碰引脚就能验证处理函数接得对不对。

## HAL 替您写的四步

上面的四步 HAL 打包成了一个函数。咱们读的是 `stm32f1xx_hal_gpio.c` 里 HAL_GPIO_Init 处理中断模式的那段，取自它的第 286 到 337 行：

```c
      /*--------------------- EXTI Mode Configuration ------------------------*/
      /* Configure the External Interrupt or event for the current IO */
      if ((GPIO_Init->Mode & EXTI_MODE) == EXTI_MODE)
      {
        /* Enable AFIO Clock */
        __HAL_RCC_AFIO_CLK_ENABLE();
        temp = AFIO->EXTICR[position >> 2u];
        CLEAR_BIT(temp, (0x0Fu) << (4u * (position & 0x03u)));
        SET_BIT(temp, (GPIO_GET_INDEX(GPIOx)) << (4u * (position & 0x03u)));
        AFIO->EXTICR[position >> 2u] = temp;
```

中间的几段是按 Mode 里的边沿位配 RTSR 和 FTSR、按事件还是中断去放 EMR 或 IMR 的读改写，写法跟下面这段 IMR 的同型，咱们就不整段搬了，它们在源码的第 298 到 327 行，您想核的话直接翻过去。IMR 那段的原文如下：

```c
        /* Configure the interrupt mask */
        if ((GPIO_Init->Mode & GPIO_MODE_IT) == GPIO_MODE_IT)
        {
          SET_BIT(EXTI->IMR, iocurrent);
        }
        else
        {
          CLEAR_BIT(EXTI->IMR, iocurrent);
        }
      }
```

对着咱们前面认过的寄存器看，头一段改的是 EXTICR，把对应的 4 位清掉再写入端口号，走的还是读改写的路数。中间被咱们略去的那几段，干的是选边沿和放 EMR、IMR 的活，读改写的形状您从末段就能看出来。还有个容易漏看的细节，函数开头调用了 `__HAL_RCC_AFIO_CLK_ENABLE()`，AFIO 的时钟使能它替您做了，手册脚注里的叮嘱，HAL 是记着的。NVIC 那一步它是没包进来的，所以用 HAL 的话，`HAL_NVIC_SetPriority` 和 `HAL_NVIC_EnableIRQ` 还得您自己调，这对函数咱们在[处理函数用 C 那一页](../../04-exceptions/01-exception-model/06-handler-in-c)见过。

## 电脑上真跑：反汇编两头对数

C 代码说的是一回事，编译器真生成了什么，咱们拿 objdump 来看。黄金模板固件照的是老办法编译，咱们对 HAL_GPIO_Init 做了反汇编：

```bash
bash .dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_GPIO_Init
```

完整的输出有 183 行，咱们把存档放在了 `.dsh/rewrite/scratch/04-exti-edge-interrupt/hal_gpio_init_disasm.txt`。EXTI 模式的段落原文如下，您接着上面 C 代码的顺序读：

```output
 8000426:	69be      	ldr	r6, [r7, #24]
 8000428:	f003 0903 	and.w	r9, r3, #3
 800042c:	f046 0601 	orr.w	r6, r6, #1
 8000430:	61be      	str	r6, [r7, #24]
 8000432:	69be      	ldr	r6, [r7, #24]
 8000434:	ea4f 0989 	mov.w	r9, r9, lsl #2
 8000438:	f006 0601 	and.w	r6, r6, #1
 800043c:	9601      	str	r6, [sp, #4]
 800043e:	9e01      	ldr	r6, [sp, #4]
 8000440:	f023 0603 	bic.w	r6, r3, #3
 8000444:	f106 4680 	add.w	r6, r6, #1073741824	@ 0x40000000
 8000448:	f506 3680 	add.w	r6, r6, #65536	@ 0x10000
 800044c:	f8d6 e008 	ldr.w	lr, [r6, #8]
 8000450:	fa08 fb09 	lsl.w	fp, r8, r9
 8000454:	ea2e 0e0b 	bic.w	lr, lr, fp
 8000458:	f8df b13c 	ldr.w	fp, [pc, #316]	@ 8000598 <HAL_GPIO_Init+0x204>
 800045c:	455d      	cmp	r5, fp
 800045e:	d013      	beq.n	8000488 <HAL_GPIO_Init+0xf4>
 8000460:	f50b 6b80 	add.w	fp, fp, #1024	@ 0x400
 8000464:	455d      	cmp	r5, fp
 8000466:	d07a      	beq.n	800055e <HAL_GPIO_Init+0x1ca>
 8000468:	f8df b130 	ldr.w	fp, [pc, #304]	@ 800059c <HAL_GPIO_Init+0x208>
 800046c:	455d      	cmp	r5, fp
 800046e:	d063      	beq.n	8000538 <HAL_GPIO_Init+0x1a4>
 8000470:	f8df b12c 	ldr.w	fp, [pc, #300]	@ 80005a0 <HAL_GPIO_Init+0x20c>
 8000474:	455d      	cmp	r5, fp
 8000476:	bf0c      	ite	eq
 8000478:	f04f 0b03 	moveq.w	fp, #3
 800047c:	f04f 0b04 	movne.w	fp, #4
 8000480:	fa0b f909 	lsl.w	r9, fp, r9
 8000484:	ea4e 0e09 	orr.w	lr, lr, r9
 8000488:	f8c6 e008 	str.w	lr, [r6, #8]
 800048c:	f8df e114 	ldr.w	lr, [pc, #276]	@ 80005a4 <HAL_GPIO_Init+0x210>
 8000490:	f410 1f80 	tst.w	r0, #1048576	@ 0x100000
 8000494:	f8de 6008 	ldr.w	r6, [lr, #8]
 8000498:	bf14      	ite	ne
 800049a:	ea46 060c 	orrne.w	r6, r6, ip
 800049e:	ea26 060c 	biceq.w	r6, r6, ip
 80004a2:	f8ce 6008 	str.w	r6, [lr, #8]
 80004a6:	f8df e0fc 	ldr.w	lr, [pc, #252]	@ 80005a4 <HAL_GPIO_Init+0x210>
 80004aa:	f410 1f00 	tst.w	r0, #2097152	@ 0x200000
 80004ae:	f8de 600c 	ldr.w	r6, [lr, #12]
 80004b2:	bf14      	ite	ne
 80004b4:	ea46 060c 	orrne.w	r6, r6, ip
 80004b8:	ea26 060c 	biceq.w	r6, r6, ip
 80004bc:	f8ce 600c 	str.w	r6, [lr, #12]
 80004c0:	f8df e0e0 	ldr.w	lr, [pc, #224]	@ 80005a4 <HAL_GPIO_Init+0x210>
 80004c4:	f410 3f00 	tst.w	r0, #131072	@ 0x20000
 80004c8:	f8de 6004 	ldr.w	r6, [lr, #4]
 80004cc:	bf14      	ite	ne
 80004ce:	ea46 060c 	orrne.w	r6, r6, ip
 80004d2:	ea26 060c 	biceq.w	r6, r6, ip
 80004d6:	f8ce 6004 	str.w	r6, [lr, #4]
 80004da:	4e32      	ldr	r6, [pc, #200]	@ (80005a4 <HAL_GPIO_Init+0x210>)
 80004dc:	f410 3f80 	tst.w	r0, #65536	@ 0x10000
 80004e0:	6830      	ldr	r0, [r6, #0]
 80004e2:	d00d      	beq.n	8000500 <HAL_GPIO_Init+0x16c>
 80004e4:	ea40 000c 	orr.w	r0, r0, ip
 80004e8:	6030      	str	r0, [r6, #0]
```

这段咱们逐块对数。咱们从开头 8000426 到 8000430 看起，r7 里装的是 0x40021000（RCC 的基地址，这一行在 8000594 的字面量池里），偏移 24 对的就是 APB2ENR，或上的 1 是 AFIOEN 对应的位，咱们读出来、或上 1、再写回去，这三步做完了，AFIO 的时钟使能就成了。中间 8000440 到 8000454 算的是 EXTICR 的地址，r6 加上 0x40010000 和 0x10000 凑出了 AFIO 基地址，偏移 8 读的是 EXTICR，清好了位等着用。8000458 到 8000480 这段咱们觉得挺好看，编译器拿传入的 GPIOx 指针跟字面量池里的基地址挨个比较，池里存的是三个，0x40010800 对的是 GPIOA，0x40011000 对的是 GPIOC，0x40011400 对的是 GPIOD，GPIOB 的 0x40010c00 没进池，是拿 0x40010800 加 0x400 凑出来比的。比中 GPIOA 就直接跳到 8000488 把拼好的 EXTICR 写回去，比中 GPIOB 和 GPIOC 的跳转落在这一段窗口之外的另外两条路上，比到 GPIOD 的场合，咱们看见编译器改用一条 ite 指令收尾，端口号 3 或 4 就是按比中与否放进 fp 的，这就是 GPIO_GET_INDEX 展开的样子。800048c 往后是四次同样的读改写，lr 从字面量池装的是 0x40010400（EXTI 的基地址，装在 80005a4 的字面量里），然后按 Mode 里的四个掩码位分别写偏移 8、12、4、0。掩码咱们在 HAL 源码里核过，RISING_EDGE 的值是 0x00100000，FALLING_EDGE 的值是 0x00200000，GPIO_MODE_EVT 的值是 0x00020000，GPIO_MODE_IT 的值是 0x00010000，跟 `stm32f1xx_hal_gpio.c` 的第 124 到 128 行一字不差。偏移 8 对的是 RTSR，12 对的是 FTSR，4 对的是 EMR，0 对的是 IMR，四个寄存器挨了四次写，C 代码说的和机器码做的对上了。

## 咱们的示例程序：按下就醒

示例咱们照黄金模板的架子搭，按键接的是 PA0，上拉用的是内部的，按下去的时候电平变低，配成了下降沿中断。程序的全文在 `.dsh/rewrite/scratch/04-exti-edge-interrupt/main.c` 里：

```c
#include "stm32f1xx_hal.h"

static volatile uint32_t press_count = 0;

void SystemClock_Config(void);

void EXTI0_IRQHandler(void)
{
  HAL_GPIO_EXTI_IRQHandler(GPIO_PIN_0);
}

void HAL_GPIO_EXTI_Callback(uint16_t GPIO_Pin)
{
  if (GPIO_Pin == GPIO_PIN_0)
  {
    press_count++;
  }
}

int main() {
  HAL_Init();
  SystemClock_Config();

  __HAL_RCC_GPIOA_CLK_ENABLE();

  GPIO_InitTypeDef def;
  def.Pin = GPIO_PIN_0;
  def.Mode = GPIO_MODE_IT_FALLING;
  def.Pull = GPIO_PULLUP;
  def.Speed = GPIO_SPEED_FREQ_LOW;
  HAL_GPIO_Init(GPIOA, &def);

  HAL_NVIC_SetPriority(EXTI0_IRQn, 2, 0);
  HAL_NVIC_EnableIRQ(EXTI0_IRQn);

  while (1) {
    __WFI();
  }
}
```

跟上一页的轮询版比，咱们的主循环只剩一条 `__WFI()`，它是等中断的指令，进了就把处理器挂起来，中断一来硬件把咱们叫醒。计数的变量加了 volatile，因为这个变量在处理函数里改、咱们随时可能在调试器里读，[内存那一章](../../03-memory/index)讲过的可见性问题在这里同样成立。配置的分工是这样，`GPIO_MODE_IT_FALLING` 这个 Mode 值一个顶了四步里的边沿和放行两步，AFIO 的时钟和 EXTICR 归 HAL_GPIO_Init 管，NVIC 的两行归您。编译是真编了的，只编了没烧：

```bash
cd .dsh/rewrite/scratch/04-exti-edge-interrupt
cmake -S . -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build build -j4
```

```output
[100%] Built target STM32F1.elf
   text	   data	    bss	    dec	    hex	filename
   3020	     12	      8	   3040	    be0	/home/charliechen/ST-forge/.dsh/rewrite/scratch/04-exti-edge-interrupt/build/STM32F1.elf
```

编出来的固件里，EXTI0 的入口换了主人没有，咱们再跑一次 nm：

```bash
arm-none-eabi-nm build/STM32F1.elf | grep -e EXTI0_IRQHandler -e EXTI_Callback
```

```output
0800010c T EXTI0_IRQHandler
08000114 T HAL_GPIO_EXTI_Callback
```

输出里的大写 T 是实打实的代码符号，不再是跟大伙挤在 0800021c 的弱定义。向量表那头咱们也真验了一遍，EXTI0_IRQn 的值是 6，前面垫了 16 个内核异常，它的槽位排在第 22 个字，落在了表起点偏移 0x58 的地方：

```bash
arm-none-eabi-objdump -s -j .isr_vector build/STM32F1.elf
```

```output
 8000050 31020008 31020008 0d010008 31020008  1...1.......1...
```

偏移 0x58 的字咱们读出来是 0d010008，按小端拼成了 0x0800010d，去掉最低位的 Thumb 位，正是 `EXTI0_IRQHandler` 的地址 0x0800010c。中断一来的时候，PC 就从槽位里拿到了这里。

## 进了入口，怎样认出是哪根线

最后一问咱们现在答。独占入口的线（0 到 4 号）其实不用认，入口本身就说明了一切，EXTI0_IRQHandler 只可能是 0 号线叫出来的。合用入口的那几个就得查了，查的依据还是 PR。咱们拿 objdump 把示例固件的处理链拉开给您看：

```bash
arm-none-eabi-objdump -d --disassemble=EXTI0_IRQHandler build/STM32F1.elf
arm-none-eabi-objdump -d --disassemble=HAL_GPIO_EXTI_IRQHandler build/STM32F1.elf
```

```output
0800010c <EXTI0_IRQHandler>:
 800010c:	2001      	movs	r0, #1
 800010e:	f000 ba55 	b.w	80005bc <HAL_GPIO_EXTI_IRQHandler>

080005bc <HAL_GPIO_EXTI_IRQHandler>:
 80005bc:	4a04      	ldr	r2, [pc, #16]	@ (80005d0 <HAL_GPIO_EXTI_IRQHandler+0x14>)
 80005be:	6951      	ldr	r1, [r2, #20]
 80005c0:	4201      	tst	r1, r0
 80005c2:	d100      	bne.n	80005c6 <HAL_GPIO_EXTI_IRQHandler+0xa>
 80005c4:	4770      	bx	lr
 80005c6:	b508      	push	{r3, lr}
 80005c8:	6150      	str	r0, [r2, #20]
 80005ca:	f7ff fda3 	bl	8000114 <HAL_GPIO_EXTI_Callback>
 80005ce:	bd08      	pop	{r3, pc}
 80005d0:	40010400 	.word	0x40010400
```

HAL 的处理函数一共六条有效指令，咱们逐条看。r2 从字面量池里拿到了 0x40010400，是 EXTI 的基地址。`ldr r1, [r2, #20]` 读的是偏移 0x14，读到的正是 PR，16 个挂起位整字读了回来。`tst r1, r0` 拿传入的引脚掩码去试，r0 里的 1 对应的是 0 号线，位上读出 1 的时候才往下走。`str r0, [r2, #20]` 往 PR 写了 1 清挂起，手册写了 rc_w1 是写 1 才清得掉的类型，咱们在反汇编里正好看见硬件照做了，然后调的是回调函数。这个顺序值得您留意，HAL 把清挂起放在了跑回调之前，要是反过来的话，回调执行期间又来了新边沿，退出前挂起位还立着的话，咱们就会多进一次。处理函数里改了计数、回主循环再读，跨执行流的时序问题咱们在[故障取证那一页](../../04-exceptions/01-exception-model/07-fault-forensics)也遇到过，这里的对策是 volatile 加上清挂起在回调之前的顺序。

套路放到合用的入口上，要换的就是掩码。EXTI9_5_IRQHandler 里咱们对 PR 的 5 到 9 位逐个试，EXTI15_10_IRQHandler 里则对的是 10 到 15 位逐个试，试到哪一位读出来的是 1，那根线的身份就是肇事者，清了一位就调一次回调。HAL 给的写法是把每个可能都调一遍 `HAL_GPIO_EXTI_IRQHandler(GPIO_PIN_x)`，函数内部的 tst 替您筛掉了没挂起的。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，程序由调试器烧了进去，按键接的是 PA0 加内部上拉）。
要观察什么：把示例程序烧进去跑，调试器挂着的场合，咱们在 press_count 上设个观察点，再翻到 EXTI_PR 的地址 0x40010414 读整字。
预期现象：按了一下按键，处理函数进了一次，press_count 加了一，进函数的时候 PR 的第 0 位是 1，退出前被写 1 清掉了，其余的 15 位保持 0。
手册依据：RM0008 Rev 21 的 10.3.6 节，PRx 在选中的边沿到达时置位、写 1 清除。
记录：待填的模板，咱们还没在开发板上验证过这一段。
:::

## 合上文档，自检一下

这一页收的是整个 GPIO 输入与按键章的尾。咱们合上文档、不查资料，把下面的问题各自答一遍：

- EXTI 在 F103 上有几根线，哪几根不接 GPIO，它们接的是什么？
- PA0 和 PB0 想各用一根中断线，行不行？PA0 和 PB1 呢？分派的开关是哪个寄存器，改它之前哪个时钟必须开着？
- 16 根线为什么只分到 7 个 NVIC 入口，哪些线合用，合用带来了什么额外工作量？
- 边沿到中断入口中间要过哪四个寄存器的关卡，挂起位清零为什么必须写 1，不清会发生什么？
- HAL_GPIO_Init 帮您包了四步里的哪几步，哪一步仍然要您自己调函数？
- 编译带中断的固件，nm 输出里弱符号 W 和代码符号 T 的差别说明什么？

答不上来的问题，咱们翻回对应的页面再读：线与引脚的对应回分派一节，入口的分配回向量表一段，四步与挂起位的事回寄存器一节，HAL 的分工回源码和反汇编两节。验证的范围咱们在这里收拢。

::: tip 三层验证
电脑：示例固件照黄金模板的参数真编了，size 和 nm 的输出都是真跑贴的，HAL_GPIO_Init 的反汇编有 183 行，整段存了档。EXTICR 的端口比较和四个寄存器写入的偏移，咱们拿字面量池里的 0x40021000、0x40010000、0x40010400，逐一对过了地址。

模拟器：[机械抖动](./02-bounce)那页的抖动模拟是电脑推演，这一页的模拟咱们没再写，EXTI 的边沿检测和挂起位在硬件里没建模，咱们没拿模拟冒充证据。

真板：按下一次处理函数进几次、PR 的读数、press_count 的变化，槽位留在了正文里，接上调试器由您来填。
:::

这一章到这就走完了。轮询、消抖、中断三样都凑齐了，一个不漏计、不空转的按键程序，您已经能从头写出来。下一站咱们去定时器那一章，消抖等待里数得越来越准的时间，该交给专门的硬件来数了。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="10.2.1"
    quotes="The EXTI controller main features are the following: Independent trigger and mask on each interrupt/event line || Detection of external signal with pulse width lower than APB2 clock period"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="10.2.5"
    quotes="EXTI line 16 is connected to the PVD output || EXTI line 17 is connected to the RTC Alarm event || EXTI line 18 is connected to the USB Wakeup event || To configure the AFIO_EXTICRx for the mapping of external interrupt/event lines onto GPIOs, the AFIO clock should first be enabled"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.4.3"
    quotes="These bits are written by software to select the source input for EXTIx external interrupt || 0000: PA[x] pin || 0001: PB[x] pin"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="7.3.7"
    quotes="Bit 0 AFIOEN: Alternate function IO clock enable || 1: Alternate Function IO clock enabled"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="10.3.1 至 10.3.6"
    quotes="Bits 19:0 MRx: Interrupt Mask on line x, 1: Interrupt request from Line x is not masked || If the interrupt is enabled on this line in the EXTI_IMR, writing a '1' to this bit when it is set to '0' sets the corresponding pending bit in EXTI_PR"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="10.3.6"
    quotes="Reset value: undefined || This bit is cleared by writing a '1' into the bit"
  />
</ReferenceCard>
