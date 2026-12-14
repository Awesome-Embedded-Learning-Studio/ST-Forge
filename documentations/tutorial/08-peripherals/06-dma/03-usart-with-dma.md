---
title: 串口配 DMA 收发
description: 串口通道在 DMA1 上是硬连线接好的哪几条，CR3 的 DMAT 和 DMAR 打开之后硬件怎么替 CPU 搬字节，HAL_UART_Transmit_DMA 里藏着哪一步多数人会看漏，以及轮询、中断、DMA 三种收发做法在处理器占用上差多少。
chapter: 8
order: 3
tags:
  - blue-pill
  - dma
difficulty: intermediate
---

# 串口配 DMA 收发

前面[通道、方向、宽度与循环模式](./02-channels-and-transfer)那页咱们把 DMA 通道的几个配置项都过了一遍，这一页就拿它们去接一个真实的外设，把串口的收发整个交给 DMA。咱们要回答的问题有两个，怎样让串口的收发完全不占处理器，以及和[接收中断与环形缓冲](../04-usart/04-receive-interrupt)那页的中断版比起来，CPU 到底省下了什么。咱们这一章是选读的，工具链、处理器、内存、异常、启动与时钟、链接与运行时这几章必修的内容读完已经够用了，您时间紧的话可以跳过这一章，回头再补它也不迟的。

## 通道是硬连线接好的

配 DMA 之前有个问题咱们得答一答，串口的请求接在哪个通道上。上一页咱们说过，每个外设的 DMA 请求用一根信号线接到 DMA 控制器，而线接到哪个通道是芯片造好时就定死了的，软件没有选择余地。ST 在 RM0008 的 13.3.7 节给了一张表 78，把 DMA1 七个通道各自接了哪些请求列成一格一格的矩阵，咱们把串口的那一行抄给您看<RefLink id="1" preview="RM0008, 13.3.7 表 78：USART1_TX 在通道 4，USART1_RX 在通道 5，其余两个串口各占一条" />：

| 外设 | 通道 2 | 通道 3 | 通道 4 | 通道 5 | 通道 6 | 通道 7 |
| --- | --- | --- | --- | --- | --- | --- |
| USART | USART3_TX | USART3_RX | USART1_TX | USART1_RX | USART2_RX | USART2_TX |

咱们手里的 Blue Pill 主要用 USART1，所以咱们要记的数只有两个，发送走的是 DMA1 通道 4，接收走的是 DMA1 通道 5。通道 4 和通道 5 上还并着定时器和 SPI 的请求，RM0008 同一节有句原话把这件事讲清了，七个外设的请求是“简单地逻辑或之后进 DMA1 的”，也就是说同一时间里一个通道上能放行的请求只有一个<RefLink id="1" />。您要是哪个项目里把通道 4 给了别的请求，串口的发送 DMA 就得让位，而这个约束是硬件造好就带上了的，改配置也是绕不开的。

## 打开串口侧的开关

DMA 通道配好了还不够，您还得让串口自己点头说愿意走 DMA。这个开关在串口的控制寄存器 3（USART_CR3）里，两个位各管一个方向的开关，RM0008 的 27.6.6 节原文写的是，第 7 位的 DMAT 置了 1 就是发送侧的 DMA 模式被使能了，第 6 位的 DMAR 置了 1 就是接收侧的 DMA 模式被使能了<RefLink id="2" preview="RM0008, 27.6.6：CR3 的 DMAT 是第 7 位，DMAR 是第 6 位，各自开关一个方向的 DMA" />。您要动用的就是 DMAT 和 DMAR 这一对位。

开关打开了之后，搬运就由事件来驱动了。发送的这一侧，27.3.13 节的原话说，只要状态寄存器里的 TXE 变成了 1，意思是发送数据寄存器空了出来，DMA 就从您配好的内存区域取一个字节写进 USART_DR<RefLink id="3" preview="RM0008, 27.3.13：TXE 一置起 DMA 就搬一个字节进 USART_DR，全部搬完还要等 TC=1" />。接收的那一侧是对称的，每收到一个字节、RXNE（接收数据寄存器非空的意思）变了 1，DMA 就把 USART_DR 里的字节搬进您的缓冲区。手册同节还给了一条多数人都会漏的嘱咐，DMA 搬完只代表内存里的字节都交出去了，最后一帧还在移位寄存器里往外走的路上，软件得等状态寄存器的 TC（发送完成）变成 1，您才能去关串口或者进 Stop 模式（那是 STM32 的一种低功耗模式，咱们把它唤醒之前 CPU 是停走的，串口也跟着咱们停），不然末尾的几个字节会被截掉的。

整条发送的通路咱们画在一张图里，您对着它看数据从内存到引脚要经过哪几站：

```mermaid
flowchart LR
    BUF[内存缓冲区] -->|"DMA1 通道 4，TXE=1 触发"| DR[USART1_DR]
    DR --> SHIFT[移位寄存器]
    SHIFT -->|"115200 波特下每字节 87 µs"| TX[PA9 引脚]
    DR -->|"字节交出去之后"| TC[TC 标志，最后一帧发完才置 1]
```

## HAL 替您做了什么

您自己摸寄存器的话，配通道、写 CR3、等 TC 这些活儿都得您亲手来。HAL 把它们装进了 `HAL_UART_Transmit_DMA`，咱们把源码里承担动作的几处挑出来。函数在 `stm32f1xx_hal_uart.c` 的 1382 行起，开头调用的 `HAL_DMA_Start_IT` 把通道启动起来，您注意它的第三个参数，外设地址给的就是 `&huart->Instance->DR`：

```c
    if (HAL_DMA_Start_IT(huart->hdmatx, *(const uint32_t *)tmp, (uint32_t)&huart->Instance->DR, Size) != HAL_OK)
```

咱们接着看，这里清掉 SR 里的 TC 标志，再把 CR3 的 DMAT 位置起来（1430 行），串口侧的开关从这里打开：

```c
    __HAL_UART_CLEAR_FLAG(huart, UART_FLAG_TC);
    ATOMIC_SET_BIT(huart->Instance->CR3, USART_CR3_DMAT);
```

您拿到返回值之后，函数就结束了，后面的 100 个字节还是 1000 个字节，CPU 一条指令都不用管的。您要是在这之后读 `huart->TxXferCount`，咱们会看见 DMA 那边每搬一个字节它就少一个数，这个变量是留给您查进度的，CPU 用不着反复读它的值。

那搬完之后呢？咱们看同一个文件 3018 行的 `UART_DMATransmitCplt` 是 DMA 通道搬完最后一个字节时进来的回调，普通模式下它替您做两件事，一件是把 DMAT 清掉、关掉发送的请求，另一件是把 CR1 的 TCIE 置起来打开 TC 中断：

```c
    ATOMIC_CLEAR_BIT(huart->Instance->CR3, USART_CR3_DMAT);
    /* Enable the UART Transmit Complete Interrupt */
    ATOMIC_SET_BIT(huart->Instance->CR1, USART_CR1_TCIE);
```

这两行正是上一节那句手册嘱咐的代码版。HAL 在这里接了一棒，DMA 搬完算的是头一段完成，等真正的 TC 中断来了、最后一帧也出了移位寄存器，`UART_EndTransmit_IT` 才调用您写的 `HAL_UART_TxCpltCallback`。所以用这个函数的时候，您的完成回调触发的那一刻，字节已经实实在在发到了线上，拿它去关串口是安全的，比裸等 TC 省心多了。

这些说法咱们在本机编译过的固件里验证过。示例工程编出来了之后，咱们对两个函数跑 objdump，命令和输出原样贴给您看：

```bash
cd .dsh/rewrite/scratch/03-usart-with-dma/hal
arm-none-eabi-objdump -d --disassemble=HAL_UART_Transmit_DMA build/STM32F1.elf
```

```output
 8001204:	f06f 0340 	mvn.w	r3, #64	@ 0x40
 8001208:	6822      	ldr	r2, [r4, #0]
 800120a:	6013      	str	r3, [r2, #0]
 800120c:	f102 0314 	add.w	r3, r2, #20
 8001210:	e853 3f00 	ldrex	r3, [r3]
 8001214:	f043 0380 	orr.w	r3, r3, #128	@ 0x80
 800121c:	e844 3100 	strex	r1, r3, [r4]
 8001220:	2900      	cmp	r1, #0
 8001222:	d1f3      	bne.n	800120c <HAL_UART_Transmit_DMA+0x58>
```

咱们逐行给您对上号。头一条 `mvn` 做的是按位取反，得到的 `0xFFFFFFBF` 写进偏移 0 的 SR，这是在清 TC 的那个第 6 位。接着的偏移 20 是 CR3，`orr.w r3, r3, #128` 把第 7 位置了 1，128 正是 DMAT 的位置。用的还是 `ldrex` 和 `strex` 这对独占访问指令，`ATOMIC_SET_BIT` 展开就是它们的真身，别的中断同时改这个寄存器也不会互相踩掉位。再看重启通道之后那次搬完的回调：

```bash
arm-none-eabi-objdump -d --disassemble=UART_DMATransmitCplt build/STM32F1.elf
```

```output
 8001256:	f102 0314 	add.w	r3, r2, #20
 800125a:	e853 3f00 	ldrex	r3, [r3]
 800125e:	f023 0380 	bic.w	r3, r3, #128	@ 0x80
 8001266:	e840 3100 	strex	r1, r3, [r0]
 800126e:	f102 030c 	add.w	r3, r2, #12
 8001272:	e853 3f00 	ldrex	r3, [r3]
 8001276:	f043 0340 	orr.w	r3, r3, #64	@ 0x40
 800127e:	e840 3100 	strex	r1, r3, [r0]
```

咱们再往下看，还是偏移 20 的 CR3，这回 `bic` 把 128 清掉了，DMAT 关了。然后是偏移 12 的 CR1，`orr` 置起了 64，TCIE 开了，和源码是一一对应的<RefLink id="4" preview="stm32f1xx_hal_uart.c：HAL_UART_Transmit_DMA 在 1382 行，UART_DMATransmitCplt 在 3018 行" />。

## 编译过的示例

完整的示例在 `.dsh/rewrite/scratch/03-usart-with-dma/hal/main.c` 里，USART1 的引脚和波特率配置与[轮询回显](../04-usart/03-polling-echo)那页相同，咱们这里只看多出来的部分。发送通道挂的是 DMA1 通道 4，方向设的是从内存到外设，普通模式搬一轮就停了下来：

```c
  hdma_usart1_tx.Instance = DMA1_Channel4;
  hdma_usart1_tx.Init.Direction = DMA_MEMORY_TO_PERIPH;
  hdma_usart1_tx.Init.MemInc = DMA_MINC_ENABLE;          /* 内存地址每字节加一 */
  hdma_usart1_tx.Init.Mode = DMA_NORMAL;
  HAL_DMA_Init(&hdma_usart1_tx);
  __HAL_LINKDMA(&huart1, hdmatx, hdma_usart1_tx);
```

接收通道挂的是通道 5，用的是循环模式，这一点和发送那边是不同的。循环模式的意思咱们在[通道、方向、宽度与循环模式](./02-channels-and-transfer)里讲过，计数减到零之后硬件自动把地址和计数装回初值接着搬。您拿它来接串口接收正合适，缓冲区从头到尾地滚个不停，线上来的字节永远有人接：

```c
  hdma_usart1_rx.Instance = DMA1_Channel5;
  hdma_usart1_rx.Init.Direction = DMA_PERIPH_TO_MEMORY;
  hdma_usart1_rx.Init.Mode = DMA_CIRCULAR;               /* 搬完一轮自动从头再来 */
  HAL_DMA_Init(&hdma_usart1_rx);
  __HAL_LINKDMA(&huart1, hdmarx, hdma_usart1_rx);

  HAL_UART_Receive_DMA(&huart1, rxbuf, sizeof rxbuf);    /* 一次调用，之后常开 */
```

咱们在主循环里发一段话只要两行，咱们把 `tx_busy` 置 1、再调发送，发完了回调里会把它清回来。CPU 发完就走了，`HAL_Delay` 睡着的时候线上还在往外送字节呢。

编译的命令和结果都是咱们在本机真跑过的，`size` 报的四个数贴在这里给您看：

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build build -j4
arm-none-eabi-size --format=berkeley build/STM32F1.elf
```

```output
   text	   data	    bss	    dec	    hex	filename
   6480	     12	    244	   6736	   1a50	build/STM32F1.elf
```

::: warning
有两组中断向量都得您开，漏掉一个的话表现会很难查。DMA1 的通道 4 和通道 5 各有自己的中断号（14 号和 15 号，定义在 CMSIS 的 `stm32f103xb.h` 里），搬完、搬半这些通知都是从它们来的。TC 的那一棒仍走 USART1 自己的 37 号中断，`HAL_UART_IRQHandler` 也在里面顺带处理溢出这一类的错误。咱们示例里的三组 `HAL_NVIC_EnableIRQ` 一组都不能少。
:::

## 和中断版比，省下的到底是什么

[接收中断与环形缓冲](../04-usart/04-receive-interrupt)那页的方案里，CPU 每收到了一个字节就要进一次中断，进一次得压八个寄存器的栈再弹回来。115200 波特下一秒收进来的就是 11520 个字节，那就是每秒一万多次的进出。换成 DMA 了之后，这个频率变了，咱们把三种做法按字节和按缓冲分别数给您看：

| 做法 | CPU 每个字节的介入 | CPU 每个缓冲的介入 | 字节间可能丢吗 |
| --- | --- | --- | --- |
| 轮询 | 死等 RXNE，全程占着 | 全程占着 | 主循环忙别的去就丢 |
| 中断 | 进一次中断 | 每字节一次，累计 N 次 | 被更高优先级压太久会溢出 |
| DMA | 不介入 | 普通模式 1 次，循环模式 2 次（半满加满） | 中断响应及时就不丢 |

省下的是频率这件事，咱们还能说得更具体些。同样是 64 字节的接收缓冲，中断版要响应的是 64 次，而 DMA 的循环模式只在经过半满和全满时各响一次，两次都由 DMA1 通道 5 的 15 号中断送进来，回调里您拿到的是“缓冲用到哪儿了”的进度信号，单个的字节反倒一次都不过您的手。发送侧的普通模式更干脆，一整段的数据只在 DMA 搬完时进一次中断，之后真正的完成通知走 TC，您要接的中断倒是只有一次。

但是有个限制咱们得摆在明处，DMA 把 CPU 解放了，换来的是缓冲区的大小要提前定好。轮询和中断的做法是收多少处理多少，而 DMA 得提前说好一轮搬多少的数，收方要是没来得及处理半满的信号、线上又涌进超过半个缓冲的字节，旧的数据就会被循环模式悄悄盖掉。所以这一套适合流量可预估的场合，比如固定帧长的传感器数据流，来一包算一包、包长不定的协议还是中断版灵活些。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们用调试器读寄存器和计数值就行了）。
要观察什么：咱们给同一段 1 KB 的串口收发各配轮询、中断、DMA 三种做法，用 DWT 的 CYCCNT 计数器（周期计数器，[调试那一章](../../07-debug/02-halt-breakpoints-watchpoints/04-cycle-counter)讲过它的开法和用法），数一数主循环和各个中断里花掉的周期数。
预期现象：咱们预计轮询版主循环的周期数大头全花在等 RXNE 上，中断版的周期数分散到每字节一次的进出里，DMA 版的主循环几乎全空闲、中断只在半满和全满时各出现一次，三者的差值就是各自的处理器占用。
手册依据：Cortex-M3 技术参考手册 r1p1（DDI 0337E）里 DWT 的 CYCCNT 寄存器一节，加上 RM0008 的 27.3.13 节 DMA 收发流程。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 全章自检

这一页收的是 DMA 整章的尾。前面的导览加两页正文加这一页，咱们走的主线是四个问题：总线矩阵上不经过 CPU 的第二个主人是谁，通道的配置项怎么填，串口的请求固定接在哪些通道上，以及把收发交给 DMA 了之后 CPU 每个缓冲还剩几次活儿。下面的题您都能答上来的话，这一章就算真过关了：

- [总线矩阵上的第二位主人](./01-second-master)：DMA 走的是哪条路？CPU 为什么能在它搬运的同时跑自己的代码？
- [通道、方向、宽度与循环模式](./02-channels-and-transfer)：CCR 里方向、地址增量、宽度、循环这几组位各写在哪个位置？循环模式计数减到零之后硬件自己做什么？
- USART1 的发送和接收各接在 DMA1 的哪个通道上？这个映射软件能改吗？依据是手册的哪张表？
- CR3 的 DMAT 和 DMAR 分别是第几位？DMA 搬完发送的数据之后，为什么还要等 TC 才能关串口？
- `HAL_UART_Transmit_DMA` 返回之后、您的 `HAL_UART_TxCpltCallback` 触发之前，中间隔着的事件是什么？这个设计对您意味着什么？
- 64 字节的循环接收一轮，CPU 要响应几次中断？换成中断版的话要几次？

DMA 这一章到这儿就全走完了。下一站咱们去 [SPI 那一章的导览](../07-spi/)，看另一个会占 DMA 请求的外设怎么跟器件换数据。SPI1 的请求在表 78 的请求矩阵里也占着一条通道，不过那一章收发走的是轮询、没开 DMA，想把它接上 DMA 的活儿，您照这一章的路数自己配就行。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="13.3.7 DMA request mapping, Table 78"
    quotes="The 7 requests from the peripherals (TIMx[1,2,3,4], ADC1, SPI1, SPI/I2S2, I2Cx[1,2] and USARTx[1,2,3]) are simply logically ORed before entering the DMA1, this means that only one request must be enabled at a time. || USART | - | USART3_TX | USART3_RX | USART1_TX | USART1_RX | USART2_RX | USART2_TX"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="27.6.6 Control register 3 (USART_CR3)"
    quotes="Bit 7 DMAT: DMA enable transmitter ... 1: DMA mode is enabled for transmission || Bit 6 DMAR: DMA enable receiver ... 1: DMA mode is enabled for reception"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="27.3.13 Continuous communication using DMA"
    quotes="Data is loaded from a SRAM area configured using the DMA peripheral ... to the USART_DR register whenever the TXE bit is set. || The software must wait until TC=1. || Data is loaded from the USART_DR register to a SRAM area configured using the DMA peripheral ... whenever a data byte is received."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL driver, stm32f1xx_hal_uart.c"
    publisher="ST"
    chapter="HAL_UART_Transmit_DMA（1382 行起）与 UART_DMATransmitCplt（3018 行起）"
    quotes="ATOMIC_SET_BIT(huart->Instance->CR3, USART_CR3_DMAT); || ATOMIC_CLEAR_BIT(huart->Instance->CR3, USART_CR3_DMAT); || ATOMIC_SET_BIT(huart->Instance->CR1, USART_CR1_TCIE);"
  />
</ReferenceCard>
