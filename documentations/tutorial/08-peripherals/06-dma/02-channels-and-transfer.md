---
title: 通道、方向、宽度与循环模式
description: 咱们把配一次 DMA 搬运要写的寄存器挨个摆出来，看通道的固定布线、软件级别和传输宽度各管什么，在电脑上算一算搬运的耗时量级，末尾交代循环模式适合的场合。
chapter: 8
order: 2
tags:
  - blue-pill
  - dma
difficulty: intermediate
---

# 通道、方向、宽度与循环模式

外设这一章是选读的，您把外设之前各章的必修内容读完就够用了，想跳过这一章直接往后的内容也可以，回头真用上 DMA 的时候再回来补，咱们来得及。

[上一页](./01-second-master)咱们把 DMA（direct memory access，一块不用 CPU 出手、自己就能读写内存的硬件，中文的叫法是直接存储器访问）请上了总线，上一页交代了它凭什么能上总线、寄存器组住在哪几个地址，可这些配置位怎么填才能让它动起来，那还是空的。这一页咱们把配置的写法补齐：配一次搬运要写的寄存器、通道的次序和传输宽度各管什么、循环模式适合的场合，数和代码咱们都在电脑上真跑，板上的现象留给实验槽位。

## 配一次搬运，要写哪几个寄存器

每个 DMA 通道有自己的一小套寄存器，一次搬运要的四个数全在里面：源地址、目的地址、个数，再加一个总管配置的寄存器。RM0008 的 13.3.3 节把配置流程列成了六步，咱们把它搬出来对一对<RefLink id="1" preview="RM0008 Rev 21, 13.3.3，Channel configuration procedure 六步：CPAR、CMAR、CNDTR、PL、CCR 各项、EN" />：

1. 往 DMA_CPARx（通道 x 的外设地址寄存器）写外设那头的地址，比如串口数据寄存器的位置。
2. 往 DMA_CMARx（通道 x 的存储器地址寄存器）写内存那头的地址，比如您准备好的发送缓冲区。
3. 往 DMA_CNDTRx（通道 x 的数量寄存器）写要传多少个数据，每传一次它减一。
4. 在 DMA_CCRx（通道 x 的配置寄存器）里用 PL 两位挑级别。
5. 还是这个 CCR，把方向、循环模式、两端地址要不要自动加、两端各按多宽传、要不要中断，一次配齐。
6. 最后把 CCR 的 EN 位写成 1，通道上岗，从此外设一来请求它就动手。

头五步是往表里填数的，最后一步搬的才是开关，开关一搬通道就上岗了。咱们翻 CMSIS 的头文件还能对上一个细节：通道的四个寄存器按 CCR、CNDTR、CPAR、CMAR 的次序排在结构体里，通道 4 的基址按 0x08 加 0x14 乘上通道号减一算出来，算出来的落点是 0x4002 0044，跟手册 13.4.3 节的偏移一个样<RefLink id="2" preview="RM0008 Rev 21, 13.4.3 DMA_CCRx：Address offset 0x08 + 20d × (channel number – 1)，CMSIS stm32f103xb.h 的 DMA_Channel_TypeDef 四个成员与 DMA1_Channel4_BASE 0x40020044" />。

通道上岗之后咱们看到的每一步搬运都是三件事，读一笔、写一笔、把 CNDTR 里的数减一<RefLink id="3" preview="RM0008 Rev 21, 13.3.1：each DMA transfer consists of three operations" />。图咱们画在下面，后文的段落全照着它讲：

```mermaid
flowchart LR
    A["外设发请求"] --> B["仲裁器挑一个通道"]
    B --> C["按 CCR 配的宽度<br/>从源读一笔"]
    C --> D["往目的写一笔"]
    D --> E["CNDTR 减一"]
    E -->|"还没到零"| A
    E -->|"归零，非循环"| F["停手，置传输完成标志"]
```

## 通道的次序：布线定死了，软件只挑班次

DMA 控制器内部还有一个自己的仲裁器，七条通道的次序就归它排，它排的时候靠两条判定，一条是硬件的布线，另一条是软件的级别，两条都不在咱们手里，只是管的方式不同。

布线咱们改不了。RM0008 的 13.3.7 节写明，各外设的请求信号是硬件直接接到某条通道上的，接在哪儿在芯片做出来的时候就定了<RefLink id="4" preview="RM0008 Rev 21, 13.3.7 与 Figure 50：请求固定接在通道 1 到 7 上" />。拿咱们会用到的串口举例，Table 78（DMA1 各通道的请求汇总表）里 USART1_TX 只出现在通道 4 的格子里，USART1_RX 只出现在通道 5 的格子里。您要用串口 1 发送配 DMA 的话，通道没得挑的余地，布线把答案定在了通道 4，代码里写 DMA1_Channel4 的理由是布线定下来的。

级别的判定归软件管。两条通道同时来请求的时候谁让谁，13.3.2 节分了两层来判：头一层比 CCR 里 PL 两位配的四个软件级别（很高、高、中、低），级别打平了，第二层就比通道号的大小，手册里举的例子是通道 2 压过通道 4<RefLink id="6" preview="RM0008 Rev 21, 13.3.2 Arbiter：软件四级，同级小号通道优先" />。咱们的用法不复杂，发送和接收各占一条布好的通道，用起来是不相扰的，PL 拿默认的中档就够用了，真有高频的采集要插队，咱们再把它提到很高。

::: warning
同一布线点上的请求是并在一起进门的。13.3.7 节写明的是，DMA1 的各路请求要过一次硬件的逻辑或才进控制器，同一时刻一条通道上能开的请求只有一个<RefLink id="7" preview="RM0008 Rev 21, 13.3.7：请求先逻辑或再进 DMA1，一条通道同时只开一个" />。咱们查 Table 78 能看到例子：USART1_TX 和 I2C2_TX 的位置都在通道 4 的格子里，串口发送和 I2C 发送没法同时走 DMA 的通道 4，按到来的次序用完一条再开另一条。
:::

还有一点跟咱们手里的芯片直接相关，咱们翻 F103C8 的数据手册就能对上 medium-density 这个词，咱们手里的 F103C8 就归在中容量器件的档位<RefLink id="8" preview="STM32F103x8/B 数据手册：medium-density performance line microcontrollers" />，RM0008 的框图脚注又写了，DMA2 只在高容量和 XL 容量的器件上才有<RefLink id="9" preview="RM0008 Rev 21, Figure 49 脚注：The DMA2 controller is available only in high-density and XL-density devices" />。咱们照着数一遍就清楚了：咱们的板子上只有 DMA1 一家，可用的通道一共七条，1 到 7 号的通道全归它管。

## 宽度与增量：一次搬多大，地址往哪走

CCR 里还有两组位咱们没细看。PSIZE 和 MSIZE 定的是外设端和内存端各按多宽来搬，13.4.3 节的位定义里写成 8 位、16 位、32 位三档<RefLink id="10" preview="RM0008 Rev 21, 13.4.3：PSIZE 与 MSIZE，8、16、32 位三档" />。配它们的时候，您心里要有两个具体的场景。外设端的宽度跟着外设数据寄存器的口径走，比如往串口发字节的场景，两端都配 8 位就对了，咱们查过 HAL 例程库里名叫 UART_HyperTerminal_DMA 的串口 DMA 收发例程，它 msp.c 里配的就是字节宽度。内存端的宽度跟着您的数组类型走，uint8_t 的数组配 8 位，uint16_t 的数组配 16 位。

地址要不要往前走的开关在另两位手里，MINC 管的是内存端，PINC 管的是外设端。增量打开之后的下一笔地址，在上一笔的基础上加 1、加 2 或者加 4，加多少由您选的宽度定<RefLink id="11" preview="RM0008 Rev 21, 13.3.3：地址按选的宽度加 1、2 或 4" />。发一段内存里的文字，MINC 是非开不可的，不然一千个字节全从缓冲区的第一个位置读出来。外设那头的情形正相反，串口的数据寄存器自始至终是同一个地址，收发一千次咱们看到的还是同一个位置，PINC 关着才是对的。上一页咱们在头文件里认过 CPAR 和 CMAR，那时只知道它们存着两头的地址。咱们当时没顾上问的是，地址会不会自己往前走，咱们从 MINC 和 PINC 身上找答案，最常见到的一组搭配就是 MINC 开着、PINC 关着。

宽度配错了会怎么样，手册也交代了。两端宽度不等的时候，对齐拼接是 DMA 自己做的，13.3.4 节的大表把九种组合一个个列了出来<RefLink id="12" preview="RM0008 Rev 21, 13.3.4 Table 76：宽度不等时的对齐拼接" />，源窄目的宽的组合写出去时高位补零，源宽目的窄的组合写出去时只留下低字节。手法是硬件自动的，您要是本想发数组里连续的十个数，MSIZE 忘了配宽，发出去的就只有每个数的前一半，接收端看到的就全是乱码，而且这样的错误不报错，查起来是最费神的。13.2 节里的说法更硬：源地址和目的地址都要按各自的宽度对齐。手册只要求地址对齐，没有写不对齐的时候硬件会发生什么，所以对齐这件事咱们只能自己在配地址的时候保证。

宽度还决定着搬运的快慢。咱们拿 8 位的宽度估一笔 1000 字节的搬运，每次传输咱们按一读一写加仲裁开销算成 5 拍，脚本和输出都贴在下面的两块里。咱们要把它当估计值看，板上的数咱们还没量过。

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-channels-and-transfer
python3 transfer_time.py
```

```output
AHB 钟 HCLK = 64000000 Hz（模板 64 MHz）
搬运 1000 个字节 = 1000 次传输（8 位宽度，一次一个）
下限：每次 2 拍（一读一写）-> 31.2 微秒
估计：每次 5 拍（读、写、仲裁、开销）-> 78.1 微秒
对照：CPU 逐字节搬运，按每字节 20 拍估 -> 312.5 微秒，CPU 这期间一条指令都没跑别的
```

量级咱们心里有数就行：1000 个字节估出来是几十微秒的事，真正省下来的是 CPU 的注意力，DMA 搬运的这几十微秒里，核能干的活一样没耽误。上一页讲过总线矩阵的轮转调度保底给核留一半带宽，它们凑到一起就是 DMA 值得用的理由。

## 循环模式：给不停来的数据准备

CNDTR 数到零之后通道怎么办的问题，CCR 里的 CIRC 位说了算，管的就是循环模式。关着的时候，一轮传完通道就停手了，13.3.3 节写的是，非循环模式下最后一笔传完就不再服务请求了，您要传下一轮，得把通道关了，才允许新的个数写进 CNDTR<RefLink id="14" preview="RM0008 Rev 21, 13.3.3：非循环传完即停，重写 CNDTR 前须先关通道" />。13.4.4 节管得更细：通道开着的时候，CNDTR 是只读的寄存器，硬件每传一笔就减了一，您只能读它，看剩下的还有多少。

CIRC 打开之后是另一番运转了：最后一笔传完之后 CNDTR 自动装回您当初写的数，地址也退回 CPAR 和 CMAR 里的起点，请求的服务就不停了。手册给它的定位就是伺候连绵不断的数据流，举的例子是 ADC 的扫描模式<RefLink id="16" preview="RM0008 Rev 21, 13.3.3 Circular mode：CNDTR 自动装回初值，请求继续服务" />。咱们补两个身边的场景：让 ADC 不停采样的场景里，数据填的是一块环形缓冲区，给串口维持一条常开的接收通道，它们的共同点是数据源从不歇，每来一批都要咱们手工重配一轮的话，省出来的注意力又全还回去了。

配循环模式有两处咱们得留心。一处是中断的用法，13.3.6 节的表里列了半传输和全传输两个事件，各自的使能位是 HTIE 和 TCIE<RefLink id="19" preview="RM0008 Rev 21, 13.3.6 Table 77：HTIF/HTIE 与 TCIF/TCIE" />。循环模式下它们的用处更大，缓冲区走到一半 HTIF 就替您叫一声，走完一圈的节点上 TCIF 再叫一声，咱们把缓冲区分成前半和后半，一半用来写、一半用来读的双缓冲手法就靠这两声接力。另一处是模式的互斥，CCR 里还剩一档存储器到存储器的搬运咱们没提过，其实它跟循环模式合不来，咱们在同一条通道上只能二选一，13.3.3 节写明的是两者不能同时用<RefLink id="17" preview="RM0008 Rev 21, 13.3.3：存储器到存储器与循环模式不能同用" />，因为存储器到存储器的搬运靠软件触发，数到零的时候就要收工，循环模式偏偏要永不归零，两头的想法是拧着的。

寄存器的写法咱们照六步的流程编了一份真代码，配的是串口 1 发送走的通道 4，咱们只交叉编译、不烧录：

```c
/* 这份文件只编不烧录，验证正文里的 DMA 通道寄存器写法能过编译。
 * DMA1 的基地址、通道结构体都来自 CMSIS 头文件 stm32f103xb.h，
 * PSIZE/MSIZE 选字节宽度的做法对齐 HAL 例程 UART_HyperTerminal_DMA 的 msp.c。 */
#include "stm32f103xb.h"

void dma1_ch4_usart1_tx_setup(uint8_t *data, unsigned len)
{
    RCC->AHBENR |= RCC_AHBENR_DMA1EN;             /* 开 DMA1 的时钟（RCC 的 AHB 时钟使能寄存器，7.3.6 节） */
    DMA1_Channel4->CPAR  = (uint32_t)&USART1->DR; /* 外设端：串口1 的数据寄存器，地址固定不动 */
    DMA1_Channel4->CMAR  = (uint32_t)data;        /* 存储端：要发的那段字节，MINC 让它往后走 */
    DMA1_Channel4->CNDTR = len;                   /* 传多少个数据，最多 65535 */
    DMA1_Channel4->CCR =
        DMA_CCR_DIR          |  /* DIR=1 从存储器读，方向是存储器到外设 */
        DMA_CCR_MINC         |  /* MINC=1 存储端地址每次往后挪一个字节 */
        DMA_CCR_TCIE         |  /* 传完一轮叫一声：开传输完成中断 */
        DMA_CCR_EN;             /* 六步里的最后一步，通道这才上岗 */
}
```

命令和反汇编咱们分开贴。输出里四处写寄存器的落点值得您核一核：通道 4 的基址 0x40020044 加上结构体的偏移，CPAR 落在加 8 的位置、CMAR 落在加 12、CNDTR 落在加 4、CCR 落在加 0，跟 CMSIS 头文件里的结构体排法一一对应，末尾写进 CCR 的 0x93 按位看，正好就是 DIR、MINC、TCIE、EN 四位的组合<RefLink id="2" preview="CMSIS stm32f103xb.h：DMA1_Channel4_BASE 0x40020044，DMA_Channel_TypeDef 成员顺序 CCR、CNDTR、CPAR、CMAR，四个位宏合计 0x93" />：

```bash
cd /home/charliechen/ST-forge/.dsh/rewrite/scratch/02-channels-and-transfer
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c \
 -DSTM32F103xB \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
 -I/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Include \
 dma_config.c -o dma_config.o
arm-none-eabi-objdump -d dma_config.o
```
```output

dma_config.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <dma1_ch4_usart1_tx_setup>:
   0:	b480      	push	{r7}
   2:	b083      	sub	sp, #12
   4:	af00      	add	r7, sp, #0
   6:	6078      	str	r0, [r7, #4]
   8:	6039      	str	r1, [r7, #0]
   a:	4b0b      	ldr	r3, [pc, #44]	@ (38 <dma1_ch4_usart1_tx_setup+0x38>)
   c:	695b      	ldr	r3, [r3, #20]
   e:	4a0a      	ldr	r2, [pc, #40]	@ (38 <dma1_ch4_usart1_tx_setup+0x38>)
  10:	f043 0301 	orr.w	r3, r3, #1
  14:	6153      	str	r3, [r2, #20]
  16:	4b09      	ldr	r3, [pc, #36]	@ (3c <dma1_ch4_usart1_tx_setup+0x3c>)
  18:	4a09      	ldr	r2, [pc, #36]	@ (40 <dma1_ch4_usart1_tx_setup+0x40>)
  1a:	609a      	str	r2, [r3, #8]
  1c:	4a07      	ldr	r2, [pc, #28]	@ (3c <dma1_ch4_usart1_tx_setup+0x3c>)
  1e:	687b      	ldr	r3, [r7, #4]
  20:	60d3      	str	r3, [r2, #12]
  22:	4a06      	ldr	r2, [pc, #24]	@ (3c <dma1_ch4_usart1_tx_setup+0x3c>)
  24:	683b      	ldr	r3, [r7, #0]
  26:	6053      	str	r3, [r2, #4]
  28:	4b04      	ldr	r3, [pc, #16]	@ (3c <dma1_ch4_usart1_tx_setup+0x3c>)
  2a:	2293      	movs	r2, #147	@ 0x93
  2c:	601a      	str	r2, [r3, #0]
  2e:	bf00      	nop
  30:	370c      	adds	r7, #12
  32:	46bd      	mov	sp, r7
  34:	bc80      	pop	{r7}
  36:	4770      	bx	lr
  38:	40021000 	.word	0x40021000
  3c:	40020044 	.word	0x40020044
  40:	40013804 	.word	0x40013804
```

反汇编里露面的三个地址都对得上号：0x40021000 是 RCC 的基址，往加 0x14 的时钟使能寄存器里写 1，开的就是 DMA1 的门，0x40013804 是串口 1 数据寄存器的地址。这段配置咱们还没在板子上跑过，搬运有没有真的发生、CNDTR 是不是真往下降，板上见分晓的时候咱们再填下面的槽位。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：咱们把 dma_config.c 里的六步配上，通道开起来前后咱们各读一次 CNDTR，再留意 DMA1 的 ISR 标志位。
预期现象：咱们应当看到 CNDTR 从写入的个数一路往下降，传输完成的时候 TCIF 就置起来了，理由是手册里 CNDTR 每传一笔减一、传完置起 TCIF 的说法。
手册依据：RM0008 Rev 21 的 13.3.1、13.3.3 与 13.4.4 节。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 下一页把这些接上真外设

这一页咱们把 DMA 配置的写法摆齐了：配一次搬运要写的四个寄存器加一个总开关 EN，六步下来通道就上了岗，通道的接法是出厂定好的，调级别是软件的事，宽度和增量定的是一次搬多大、地址往哪走，循环模式伺候的是不停来的数据流。光看手法咱们还不算会，[下一页](./03-usart-with-dma)咱们把串口 1 的收发真正挂上 DMA，拿 HAL 的接口把这些寄存器位一个个落到实处。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.3 DMA channels, Channel configuration procedure"
    quotes="1. Set the peripheral register address in the DMA_CPARx register. || 6. Activate the channel by setting the ENABLE bit in the DMA_CCRx register."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008 与 CMSIS 头文件 stm32f103xb.h"
    publisher="ST"
    chapter="13.4.3 DMA_CCRx 地址偏移，stm32f103xb.h 的通道定义与 CCR 位宏"
    quotes="Address offset: 0x08 + 20d × (channel number – 1) || #define DMA1_Channel4_BASE (AHBPERIPH_BASE + 0x00000044UL) || DMA_CCR_DIR 0x10、DMA_CCR_MINC 0x80、DMA_CCR_TCIE 0x02、DMA_CCR_EN 0x01，合计 0x93"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.1 DMA transactions"
    quotes="In summary, each DMA transfer consists of three operations: the loading of data ... the storage of the data ... the post-decrementing of the DMA_CNDTRx register"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.7 DMA request mapping, Figure 50 与 Table 78"
    quotes="The peripheral DMA requests can be independently activated/de-activated by programming the DMA control bit in the registers of the corresponding peripheral. || Table 78：USART1_TX 在 Channel 4 列，USART1_RX 在 Channel 5 列，其余列为 -"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.2 Arbiter"
    quotes="Software: each channel priority can be configured in the DMA_CCRx register. There are four levels || Hardware: ... the channel with the lowest number will get priority"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.7 DMA request mapping"
    quotes="The 7 requests from the peripherals ... are simply logically ORed before entering the DMA1, this means that only one request must be enabled at a time"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="STM32F103x8/B datasheet"
    publisher="ST"
    chapter="Description"
    quotes="The STM32F103xx medium-density performance line family ... The STM32F103x8 and STM32F103xB medium-density performance line microcontrollers"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="Figure 49 脚注"
    quotes="The DMA2 controller is available only in high-density and XL-density devices."
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.4.3 DMA_CCRx 位定义"
    quotes="PSIZE[1:0]: Peripheral size，00: 8-bits, 01: 16-bits, 10: 32-bits || MSIZE[1:0]: Memory size，00: 8-bits, 01: 16-bits, 10: 32-bits"
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.3 DMA channels, Pointer incrementation"
    quotes="If incremented mode is enabled, the address of the next transfer will be the address of the previous one incremented by 1, 2 or 4 depending on the chosen data size."
  />
  <ReferenceItem
    id="12"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.4 Table 76 与 13.2 对齐要求"
    quotes="When PSIZE and MSIZE are not equal, the DMA performs some data alignments as described in Table 76. || Source/destination addresses must be aligned on the data size."
  />
  <ReferenceItem
    id="14"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.3 DMA channels 与 13.4.4 DMA_CNDTRx"
    quotes="In order to reload a new number of data items to be transferred into the DMA_CNDTRx register, the DMA channel must be disabled. || Once the channel is enabled, this register is read-only, indicating the remaining data to be transferred."
  />
  <ReferenceItem
    id="16"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.3 DMA channels, Circular mode"
    quotes="Circular mode is available to handle circular buffers and continuous data flows (e.g. ADC scan mode). || the DMA_CNDTRx register is automatically reloaded with the initially programmed value"
  />
  <ReferenceItem
    id="17"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.3 DMA channels, Memory to Memory mode"
    quotes="Memory to Memory mode may not be used at the same time as Circular mode."
  />
  <ReferenceItem
    id="19"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="13.3.6 Interrupts, Table 77"
    quotes="An interrupt can be produced on a Half-transfer, Transfer complete or Transfer error for each DMA channel. Separate interrupt enable bits are available for flexibility."
  />
</ReferenceCard>
