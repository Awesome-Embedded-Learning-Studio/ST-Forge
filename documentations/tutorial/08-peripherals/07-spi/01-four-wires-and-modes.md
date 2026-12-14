---
title: 四根线与四种模式
description: SPI 的四根线各干什么活，主机怎样用一根时钟线带着从机换数据，从机怎样被片选选中，时钟极性和相位又怎样配出四种模式。
chapter: 8
order: 1
tags:
  - blue-pill
  - spi
difficulty: beginner
---

# 四根线与四种模式

前面几章咱们把 GPIO、串口、I2C、DMA 和定时器挨个走过了一遍，这一章的 SPI 是同一个思路的延续，属于选读的内容，您要是赶着把主线走完，跳过这一章回头再来也是来得及的。串口那两根 TX 和 RX 的连法咱们见过，两边各揣各的时钟，靠提前约好的波特率对表。I2C 那边咱们已经尝到了甜头，时钟也走线了，从机就不用自己揣表了。SPI 走的是同一条路，而且走得更直白，它干脆拉了四根线过来，时钟拉了一根、数据拉了两根，片选也备了一根。RM0008 的 25.1 节介绍这个接口的时候说，它跟外部设备做的是同步的串行通信，接口也是能配成主机的，由主机给外面的从机提供通信时钟 SCK<RefLink id="1" preview="RM0008 Rev 21, 25.1 SPI introduction：同步串行通信，主机提供 SCK" />。这一页咱们回答三个问题，四根线各自干什么活，从机又是怎样被选中的，时钟的极性和相位又怎样定出四种模式。寄存器怎么配、真的去读一颗 Flash 的 ID，咱们放到下一页[读一颗串行 Flash 的 JEDEC ID](./02-read-a-jedec-id)里动手做。

## 四根线各干什么活

RM0008 的 25.3.1 节把四个引脚挨个报了名字<RefLink id="2" preview="RM0008 Rev 21, 25.3.1 General description：MISO、MOSI、SCK、NSS 四个引脚" />。MOSI 管的是主机往从机送数，它的全称是 Master Out / Slave In（主出从进），接法是主机的输出口对着从机的输入口。MISO 走的是反方向，它的全称是 Master In / Slave Out（主进从出），主机从这根线上收的就是从机送来的数。SCK 走的是串行时钟，主机模式下它是从 STM32 这头打出来的，从机那头收的就是它。NSS 干的是从机选择的活，缩写是从 slave select 来的，挑人的门道咱们放到下一节细说。

[串口一章](../04-usart/01-frame-and-baud)里咱们给两个设备各拉了两根线，加起来就是四根了，装的全是数据。SPI 的四根线里装数据的只有两根，其余一根走的是时钟，一根做的是片选，这个差别值得您停下来看一眼。线少了没错，可代价也跟着来了，主机要多干一份活了，节拍是它自己打出来的，轮到谁接话也是它指定的。

咱们把一主一从的接法画给您，四根线怎么交叉着接，图里一目了然：

```mermaid
flowchart LR
    subgraph M["主机（STM32）"]
        MR["8 位移位寄存器"]
    end
    subgraph S["从机（外部器件）"]
        SR["8 位移位寄存器"]
    end
    M -- "MOSI：主机出、从机进" --> S
    S -- "MISO：从机出、主机进" --> M
    M -- "SCK：主机打的节拍" --> S
    M -. "NSS：拉低选中" .-> S
```

两个移位寄存器（shift register）是理解 SPI 的入口。这东西一次装的是一个字节，时钟打一拍的时候，装着的位就整体挪一格。RM0008 的 25.3.1 节配了一张单主单从的连线图，两个 8 位的移位寄存器头尾接成了一个环<RefLink id="2" />。主机往自己的移位寄存器里写一个字节，时钟打的每一拍都让它往从机那边挪一位，同时从机的位也朝主机这边挪一位。八个节拍打完了，两个字节恰好互换了位置。所以 SPI 的收和发是同时进行的，您想读从机的一个字节，您也得照样往它那儿写一个字节过去，写的内容往往不讲究，这样的字节大家管它叫哑字节。收发同拍的这件事，等咱们下一页真去读 Flash 的 ID 的时候，您就能亲手摸到它了。

## 从机怎样被选中

咱们把总线摆开来想一想，一根数据线大家都用，SCK 也是大家一起听，那总得有个办法指明这一轮跟的是谁，不然几个从机同时开了口，就把线顶在一起了。干这个活的就是 NSS。RM0008 给它的叫法是片选（chip select），主机靠它一个个地挑从机来通信，免得数据线上起了竞争<RefLink id="2" />。咱们把从机的 NSS 拉到低电平，它就算被选中了，可以往线上说话了。没被选中的从机呢，咱们能见到的一般器件会把 MISO 让成高阻态，也就是不拉高也不拉低、把线让出来的状态。这个做法的依据就是刚才那句避免数据线竞争的手册原话，不然两个从机的输出会在同一根线上打架。

在 Blue Pill 上咱们自己当主机，挑人的办法其实最朴素，拿一根普通 GPIO 接到从机的 NSS 上，要跟谁说话的话，就把那根线给拉低了，说完了再拉高。RM0008 在主模式的配置流程里也交代了同样的做法，当主机要跟的从机需要在两次传输之间被断开时，NSS 是要配成普通 GPIO 的，或者把翻转的活交给另拿的一根 GPIO 来做<RefLink id="3" preview="RM0008 Rev 21, 25.3.3：从机需在传输间被断开时，NSS 配成 GPIO 由软件翻转" />。片上那个 NSS 引脚咱们反而可以不用，把它挪去做别的事也行。

STM32 的 SPI 还给了 NSS 另外的几种管法，都归 SPI_CR1 的 SSM 位管。RM0008 的 25.3.1 节列了三种组合<RefLink id="4" preview="RM0008 Rev 21, 25.3.1 NSS pin management：SSM=1 软件管，SSM=0 且 SSOE=1 输出，SSM=0 且 SSOE=0 输入" />。SSM 写 1 走的是软件管理，从机选中的信息改由寄存器里的 SSI 位从内部给出，外面的 NSS 引脚彻底解放了。SSM 写 0 走的是硬件管理，里面还再分了两档，SPI_CR2 的 SSOE 写 1 的时候 NSS 变成输出，主机一开始了通信，它就被硬件拉低了，适用于主机要带着一串从机一起使能的场合。SSOE 写 0 的时候 NSS 是输入，从机就是靠它被选中的，多主机的仲裁也用的这一档。咱们本教程里当主机用，软件管就够了，SSM 和 SSI 两位在下一页配寄存器的时候还会见面。

## 时钟极性与相位，四种模式

SPI 没有统一规定时钟长什么样，所以每个器件都留了两个位让您跟它对齐。一个管的是时钟极性，英文缩写成了 CPOL（clock polarity），管的是不传数据的时候 SCK 停在高还是低。RM0008 的 25.3.1 节写明了，CPOL 清零的话空闲电平是低的，置位的话是高的<RefLink id="5" preview="RM0008 Rev 21, 25.3.1 Clock phase and clock polarity：CPOL 决定空闲电平，0 低 1 高" />。另一个管的是时钟相位，英文缩写成了 CPHA（clock phase），管的是数据在哪个边沿被锁存，也就是从机在时钟的哪一个跳变沿上把线上的位收进自己的移位寄存器。CPHA 置位的话数据在第二个跳变沿锁存，清零的话第一个跳变沿就锁存<RefLink id="5" />。

两个位各自的取值有两种，摆在一起就凑出了四种组合，SPI 圈子里给它们的叫法是模式 0 到模式 3。咱们给您列成一张对照表，这是真正的四选一，值得咱们逐项看一遍：

| 模式 | CPOL | CPHA | 空闲电平 | 锁存边沿 |
| --- | --- | --- | --- | --- |
| 0 | 0 | 0 | 低 | 第一个边沿（上升沿） |
| 1 | 0 | 1 | 低 | 第二个边沿（下降沿） |
| 2 | 1 | 0 | 高 | 第一个边沿（下降沿） |
| 3 | 1 | 1 | 高 | 第二个边沿（上升沿） |

表里的模式号是 SPI 圈子的通用叫法，手册里写的只有 CPOL 和 CPHA 两个位的取值，您在器件手册上看到“支持模式 0 和模式 3”这样的句子，照表查回两位的取值就能配。不少串行 Flash 器件平常用的就是模式 0 和模式 3，咱们拿到一颗新的，还是查它的数据手册最稳，咱们下一页用的就是模式 0。

配错了会怎么样，这是您自然会问的问题，答案其实很直接，两边锁存的节拍对不上了，收进来的位就串了行，读回来的字节面目全非。所以 RM0008 在同一节里连写了几条 Note，咱们给您归成两句。在改 CPOL 和 CPHA 之前的话，SPI 是得关掉的，也就是清掉 SPI_CR1 的 SPE 位，通信进行当中这几个位是都不许动的。主机和从机必须配的是同一个模式，SCK 的空闲电平也得跟选好的极性一致<RefLink id="5" />。您拿到一颗新器件不知道该配哪个模式的话，查它的数据手册，SPI 时序图里 SCK 的空闲停在哪、第一个边沿采不采样，两个答案对了上去，模式就出来了。

## 主机的节拍能打多快

SCK 的频率也归软件定，靠的是 SPI_CR1 里 bits 5:3 的 BR[2:0]。RM0008 的 25.5.1 节给了完整的八档，从输入时钟除 2 一直排到了除 256<RefLink id="6" preview="RM0008 Rev 21, 25.5.1 SPI_CR1：BR[2:0] 从 fPCLK/2 到 fPCLK/256 共八档" />。这里说的输入时钟是 SPI 所挂总线上的外设时钟，SPI1 挂的是 APB2，SPI2 和 SPI3 挂的则是 APB1，模板的分频咱们在[总线与预分频那一页](../../05-boot-and-clock/02-clock-tree/03-buses-and-prescalers)已经核对过了。分频的档位是二的幂次这件事咱们得指给您，除 3、除 5 这样的档是不存在的，想要精确的中间频率，只能回头改 APB 那一级的分频。

咱们拿黄金模板的时钟把八档全算了一遍，模板跑 HSI 的 64 MHz，PCLK2 拿到的是 64 MHz，PCLK1 拿到的是 32 MHz，算式和输出都放在仓库的 `.dsh/rewrite/scratch/01-four-wires-and-modes/` 下面，您想复跑或者改成分频的话，咱们照着敲就行：

```bash
python3 .dsh/rewrite/scratch/01-four-wires-and-modes/spi_baud.py
```

```output
BR[2:0]   分频   SPI1 SCK (PCLK2=64MHz)   SPI2 SCK (PCLK1=32MHz)
000      2             32.000 MHz             16.000 MHz
001      4             16.000 MHz              8.000 MHz
010      8              8.000 MHz              4.000 MHz
011     16              4.000 MHz              2.000 MHz
100     32              2.000 MHz              1.000 MHz
101     64              1.000 MHz              0.500 MHz
110    128              0.500 MHz              0.250 MHz
111    256              0.250 MHz              0.125 MHz
```

表里的数咱们建议您别背，用到哪颗器件的时候查它的手册要多少 MHz，再回表里挑一档不超过它的。慢其实并不坏，读 ID 这类操作对时钟快慢的要求不高，按手册的时序，只要时钟落在器件允许的范围内，慢一档反而稳当。咱们下一页的实验挑的就是 BR=111 这一档最慢的。

SCK 真跳的频率只有拿示波器接在 PA5 上才看得到，咱们还没在开发板上量过，留一个位置给您：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们拿示波器探笔搭在引脚上量）。
要观察什么：主机发起一次传输的时候，咱们量 SPI1 的 SCK 引脚（PA5）上的方波频率。
预期现象：咱们按 BR[2:0] 挑的那一档算出来的频率，跟量到的频率应当对得上，理由是手册说主模式下的串行时钟由波特率发生器从 PCLK2 分频得出。
手册依据：RM0008 Rev 21 的 25.3.1 节框图里 SCK 接着波特率发生器，25.5.1 节的 BR[2:0] 给出了八档分频。
记录：待填的模板，咱们还没在开发板上验证过。
:::

四根线、片选和四种模式都认全了，下一页咱们就照这套机制，把一颗串行 Flash 的 JEDEC ID 读出来给您看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.1 SPI introduction"
    quotes="The serial peripheral interface (SPI) allows half/full-duplex, synchronous, serial communication with external devices. The interface can be configured as the master and in this case it provides the communication clock (SCK) to the external slave device."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.1 General description"
    quotes="MISO: Master In / Slave Out data. || MOSI: Master Out / Slave In data. || SCK: Serial Clock output for SPI masters and input for SPI slaves. || NSS: Slave select. This pin acts as a 'chip select' to let the SPI master communicate with slaves individually and to avoid contention on the data lines."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.3 Configuring the SPI in master mode"
    quotes="When a master is communicating with SPI slaves which need to be de-selected between transmissions, the NSS pin must be configured as GPIO or another GPIO must be used and toggled by software."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.1 Slave select (NSS) pin management"
    quotes="Software NSS management (SSM = 1): The slave select information is driven internally by the value of the SSI bit in the SPI_CR1 register. || NSS output enabled (SSM = 0, SSOE = 1): The NSS signal is driven low when the master starts the communication and is kept low until the SPI is disabled."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.1 Clock phase and clock polarity"
    quotes="The CPOL (clock polarity) bit controls the steady state value of the clock when no data is being transferred. If CPOL is reset, the SCK pin has a low-level idle state. If CPOL is set, the SCK pin has a high-level idle state. || If the CPHA (clock phase) bit is set, the second edge on the SCK pin ... is the MSBit capture strobe. || Prior to changing the CPOL/CPHA bits the SPI must be disabled by resetting the SPE bit. Master and slave must be programmed with the same timing mode."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.5.1 SPI control register 1 (SPI_CR1)"
    quotes="Bits 5:3 BR[2:0]: Baud rate control. 000: fPCLK/2 ... 111: fPCLK/256."
  />
</ReferenceCard>
