---
title: 控制器寄存器、状态与勘误
description: F103 的 I2C 控制器有哪九个寄存器，SR1 和 SR2 里的状态位怎么读，勘误表里记了哪些已知的毛病，写驱动之前要避开什么。
chapter: 8
order: 3
tags:
  - blue-pill
  - i2c
difficulty: intermediate
---

# 控制器寄存器、状态与勘误

上一页的[一次寄存器读写](./02-register-write-read)里，咱们已经拿着几个寄存器把一次读写走完了。本页咱们把控制器整个看全：它一共有哪几个寄存器、SR1 和 SR2 里的状态位都什么意思，然后咱们再翻一翻 ST 的勘误表，看这颗芯片的 I2C 外设承认自己有哪些毛病，咱们写驱动的时候怎么绕开。之所以要读勘误表，是因为表里记的几个问题，踩上之后的现象非常像咱们自己的代码写错了，不提前知道的话，您会花很多时间在自己没写错的地方找错误。

## 控制器的全部家当：九个寄存器

咱们这块 Blue Pill 上有两个 I2C 控制器，咱们在 RM0008 的寄存器边界地址表里能查到它们的住址，I2C1 挂在 APB1 的总线上，咱们查到的地址落在 0x4000 5400 的一段区间里。紧挨着的 I2C2，它的区间是 0x4000 5800 到 0x4000 5BFF<RefLink id="1" preview="RM0008, 3.3 节 Table 3 寄存器边界地址表：I2C1 在 0x4000 5400，I2C2 在 0x4000 5800，都挂 APB1" />。咱们数得到每个控制器里面的九个寄存器，还得留意 RM0008 的 26.6 节开头写的一条要求，这些寄存器的访问要按 16 位半字或 32 位字来做，所以咱们写代码时别拿单个字节去读写它们<RefLink id="2" preview="RM0008, 26.6：寄存器须按半字或字访问" />。

咱们把 CMSIS 头文件里定义的寄存器布局搬来和手册对了一遍。头文件 `stm32f103xb.h` 里定义了一个 `I2C_TypeDef` 的结构体，成员顺序正好对着九个寄存器的排布。咱们写了个小程序，把每个成员的偏移量打出来：

```bash
gcc -I third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
    -I third_party/STM32CubeF1/Drivers/CMSIS/Include \
    .dsh/rewrite/scratch/03-controller-and-errata/i2c_offsets.c -o i2c_offsets
./i2c_offsets
```

```output
sizeof(I2C_TypeDef) = 36
CR1   +0
CR2   +4
OAR1  +8
OAR2  +12
DR    +16
SR1   +20
SR2   +24
CCR   +28
TRISE +32
I2C1 = 0x40005400  I2C2 = 0x40005800
```

咱们看到结构体总大小是 36 字节，每个成员的偏移量跟 RM0008 各小节给的地址偏移一一对上了，两个基地址也和寄存器边界地址表对上了。九个寄存器的名单咱们列成表，其中 CR1、CR2、SR1 和 SR2 咱们后面单说，其余的咱们看表格一行就够用了：

| 偏移 | 寄存器 | 复位值 | 管什么 |
| --- | --- | --- | --- |
| 0x00 | I2C_CR1 | 0x0000 | 控制器开关和动作，起始、停止、应答都在这里发 |
| 0x04 | I2C_CR2 | 0x0000 | 外设时钟频率和三类中断的开关 |
| 0x08 | I2C_OAR1 | 0x0000 | 自己的从机地址，咱们当从机时才用得上 |
| 0x0C | I2C_OAR2 | 0x0000 | 第二个从机地址，双地址识别用 |
| 0x10 | I2C_DR | 0x0000 | 数据寄存器，发和收都走它 |
| 0x14 | I2C_SR1 | 0x0000 | 状态寄存器 1，事件和错误标志都在这里 |
| 0x18 | I2C_SR2 | 0x0000 | 状态寄存器 2，读它有讲究，下面单说 |
| 0x1C | I2C_CCR | 0x0000 | 时钟控制，SCL 的频率由它决定 |
| 0x20 | I2C_TRISE | 0x0002 | SCL 最大上升时间，补进时钟计算 |

咱们列的偏移和复位值出自 RM0008 的 26.6.1 到 26.6.9 各小节，每小节的开头都印着它们<RefLink id="3" preview="RM0008, 26.6.1–26.6.9：各寄存器的地址偏移与复位值" />。

## CR1 和 CR2：发号施令的两个寄存器

咱们当主机用的时候，CR1 里有四个位是天天打交道的。PE 位是外设的总开关，咱们写 1 才开得动它，RM0008 还补了一句，通信没结束的时候咱们别把它清零，要清也得等这轮的通信收尾<RefLink id="3" />。START 和 STOP 两位是软件写 1 请硬件发起始和停止条件的，硬件发完之后自己把它们清了，咱们把 START 位再次置 1 就是重复起始<RefLink id="3" />。ACK 位管的是应答，咱们置 1 之后每收完一个字节硬件自动在总线上应答，外设一关硬件也会把它清了<RefLink id="3" />。

CR1 里还有一位管软件复位的 SWRST。咱们把它置 1 之后整个外设回到复位状态，RM0008 的说明里写明了它的用途，总线出毛病、BUSY 标志卡住的时候，咱们拿它把外设重新初始化一遍，不过置 1 之前咱们要确认总线上的线都放开了<RefLink id="3" />。勘误表里恰好有一条办法是用它的，咱们下面细说。

CR2 里最要紧的是低六位的 FREQ 字段，咱们要把 APB1 的实际频率以 MHz 为单位填进去，硬件拿它生成符合规范的建立和保持时间，手册给的合法范围是 2 到 50 MHz<RefLink id="4" preview="RM0008, 26.6.2：FREQ 填 APB 频率的 MHz 值，合法范围 2 到 50 MHz" />。同一章 26.6.8 节还给 CCR 的配置加了两条门槛，所以咱们配的时候要留意。门槛一是 APB1 的频率至少 2 MHz，才跑得动 100 kHz 的标准模式。快速模式对频率的要求则是至少 4 MHz。CCR 和 TRISE 的配置都得放在外设还关着的时候做，也就是 PE 等于 0 的状态<RefLink id="5" preview="RM0008, 26.6.8：Fm 模式要求 PCLK1 不低于 4 MHz，CCR 只能在 PE=0 时配置" />。上一页咱们配时钟的时候已经照办了这几条要求。

## 状态位：SR1 和 SR2 怎么读

状态寄存器是咱们驱动代码里读得最多的地方，两个寄存器的分工是 SR1 装事件和错误，SR2 装控制器的当前身份。SR1 里事件类的标志一共七个，咱们当主机打交道最多的是这么六个：SB 是起始条件发出去了，ADDR 是地址阶段结束，BTF 是字节搬完了、数据寄存器和移位寄存器都满了，RxNE 是收到了一个字节等着咱们读，TxE 是数据寄存器空了可以装下一个，ADD10 只在十位地址模式用。第七个 STOPF 是从机收到停止条件时用的，咱们当主机碰不到它<RefLink id="6" preview="RM0008, 26.6.6：SR1 的 SB、ADDR、BTF、RxNE、TxE 等事件标志" />。错误类的标志咱们也认一认，BERR 是总线上出现了位置不对的起始或停止条件，ARLO 是多主机仲裁输了，AF 是对方没应答咱们，OVR 是溢出的标志，PECERR 和 TIMEOUT 是 SMBus（跑在 I2C 电气层上的一套系统管理总线协议）的标志，SMBALERT 也是它的报警标志，咱们平时用 I2C 模式碰不到它们<RefLink id="6" />。

SR2 里的 BUSY 告诉咱们总线上有没有通信在进行，硬件一看到 SDA 或 SCL 为低就置 1 了，看到总线上的停止条件才清 0。MSL 告诉咱们控制器现在是主机还是从机，TRA 告诉咱们当前是发还是收<RefLink id="7" preview="RM0008, 26.6.7：SR2 的 BUSY、MSL、TRA 标志" />。另外读 SR1 再读 SR2 的组合本身有副作用，RM0008 在 26.6.7 节开头用一段 Note 讲了这件事，读完 SR1 再读 SR2 会把 ADDR 的标志清掉，哪怕 ADDR 是在咱们读完 SR1 之后才置起来的。所以手册定的要求是，咱们只有在 SR1 里确认 ADDR 置位了，才去读 SR2 的内容<RefLink id="7" />。上一页咱们清 ADDR 用的就是这个读 SR1、读 SR2 的固定顺序，SB 标志的清除顺序是另一套，咱们读 SR1 之后写 DR。

这些标志怎么变成中断，RM0008 的 26.4 节有一张表：事件类的七个标志逻辑或在一起，走的是事件中断。错误类的七个标志也逻辑或在一起，走的是错误中断。CR2 里的 ITEVTEN、ITBUFEN 和 ITERREN 三个使能位，分别当它们的开关<RefLink id="8" preview="RM0008, 26.4 Table 189：事件标志与错误标志各自或成一个中断通道" />。所以一个 I2C 控制器占两个中断号，咱们在 CMSIS 头文件 `stm32f103xb.h` 的中断号列表里能数出来，I2C1 的事件中断是 31 号、错误中断是 32 号，I2C2 的是 33 和 34 号。

## 勘误表里记了什么

手册讲的是这颗芯片应该怎么表现，勘误表承认的是它实际哪里做不到。咱们手里拿的是 STM32F103x8/B 中容量器件的勘误表，文档页脚印的是 ES096 Rev 15，2022 年 3 月出的版本。它的 2.8 节专讲 I2C，一共列了七条，每一条标注的适用范围都是文档覆盖的全部器件型号。咱们逐条过，每条咱们都从现象看起，再落到怎么绕开。

勘误 2.8.1 管的是事件响应的时机。EV7（每收到一个字节后该去读数据寄存器的那个事件）、EV6_3（地址阶段结束后的读数据序列）这类事件的处理必须在当前字节传完以前就做完，晚了就会多收一个字节、重复读同一个字节或者丢数据。勘误表给了三个绕开的办法：办法一是整体用 DMA，除了主机只收一个字节的场合。办法二是拿中断来响应事件的做法，把 I2C 中断的等级提到最高的档位，让它不被别的中断打断。办法三是咱们对个别事件手工把 SCL 拉住<RefLink id="9" preview="ES096 Rev 15, 2.8.1：事件须在当前字节传完前处理，绕开办法为 DMA、最高等级的中断或手工拉住 SCL" />。咱们上一页等 BTF 置起再收尾的时候，是硬件的时钟拉伸把 SCL 拉住替咱们争取了时间，方向和办法三是一路的，只是拉线的手还在硬件那边，办法三要咱们自己把它接过来。

勘误 2.8.2 叫数据寄存器读进错的数据，对咱们写轮询收数据的驱动最要紧。主机接收按 RM0008 列的收法二收尾的时候（收两个以上字节时等 BTF 置起再发停止的收法），如果软件读倒数第二个数据读晚了，没赶上停止条件上总线的时机，移位寄存器里的最后一个字节就会被移错一位。绕开的办法里最实用的是把全部中断屏蔽掉，屏蔽的区间是写 STOP 和读倒数第二个数据之间。ST 的 I2C 主模式示例应用笔记 AN2824（文档号 Doc ID 15021，Rev 4）的轮询例程里就是照这个写的，它在收尾流程旁边补了 Note，写明按勘误 2.8.2 的要求，中断的屏蔽区间是写 STOP 和读 DataN-1 之间，单字节和两字节的收尾也有对应的屏蔽区间<RefLink id="10" preview="AN2824 Rev 4, 1.2.1：因勘误 2.8.2，写 STOP 与读 DataN-1 之间须屏蔽中断" />。勘误表还给了咱们一个釜底抽薪的办法，咱们让 DMA 或等级最高的中断来及时处理 RxNE，BTF 就根本没有出现的机会<RefLink id="9" />。

勘误 2.8.3 是 SMBus 的不完整支持，从机没法对一个无效的字节回 NACK。咱们不做 SMBus 的话，它就不碍咱们的事，咱们知道有这回事就行。

勘误 2.8.4 管总线上出现了不该出现的停止条件。总线被干扰时若收到一个位置不对的停止条件，控制器可能进不了主模式，BERR 的标志也不一定置起来。绕开的办法是咱们在置 START 之后加一个超时，超时了还没等到 SB 标志置位，就用 CR1 的 SWRST 位把外设复位一遍，检测到 BERR 且 START 还置着时咱们同样处理<RefLink id="9" />。这正是 RM0008 在 SWRST 位定义旁提的那个用途，两份文档在这里对上了。

勘误 2.8.5 是重复起始的建立时间在标准模式 88 到 100 kHz 这个区间可能轻微超标，条件是主机模式、SCL 上升时间超过 300 纳秒或者从机拉住了时钟。绕开的办法很直接，咱们把频率降到 88 kHz，或者从机支持的话用快速模式<RefLink id="9" />。上一页咱们按 100 kHz 配的 CCR，而那页的随机读恰恰用了重复起始，所以咱们那套配置严格说落进了风险区间里。真要做多点读写的驱动时，咱们把总线降到 88 kHz 是最省事的稳妥选法。

勘误 2.8.6 发生在从机发送且关闭时钟拉伸的时候，软件写 DR 晚了，数据有效时间就会违反规范的要求，而且 OVR 标志不报。绕开的办法是把 CR1 里的 NOSTRETCH 位保持为 0，让时钟拉伸的机制替软件争取时间，咱们实在要关拉伸的话，就把要发的数据早一点写进 DR，并把总线的速度也降一降<RefLink id="9" />。咱们当主机时管不到它，将来配从机发送的时候才会用上。

勘误 2.8.7 是最邪门的一条，模拟滤波器在上电复位或者静电的冲击之后可能卡在低电平，结果 BUSY 标志一直置着，主机模式就进不去了，咱们用 SWRST、外设复位、系统复位都清不掉它，而且是随机出现的。绕开的办法是咱们把 SCL 和 SDA 的引脚临时改成普通开漏输出，按固定的顺序各拉低再放开一遍，逼着滤波器跟着翻转了一次，然后咱们走 SWRST 复位外设、重新置 PE，全程一共十五步的序列，勘误表里逐行列了出来<RefLink id="11" preview="ES096 Rev 15, 2.8.7：滤波器卡低时按十五步用 GPIO 翻转 SCL、SDA 解开 BUSY" />。咱们把十五步归并成八段画成图，步骤多但方向是简单的，就是把两根线从外设的手里接过来，各动了一遍，再交回外设的手里：

```mermaid
flowchart TD
    A["清 PE，关掉 I2C 外设"] --> B["SCL、SDA 改普通开漏输出，写高"]
    B --> C["读 IDR 确认两根线都是高"]
    C --> D["SDA 拉低，读 IDR 确认"]
    D --> E["SCL 拉低，读 IDR 确认"]
    E --> F["SCL 放开确认高，SDA 放开确认高"]
    F --> G["两脚改回复用开漏"]
    G --> H["SWRST 置 1 再清 0，置 PE 开外设"]
```

## 写驱动之前，避开这几件事

七条勘误加上手册里关于读取顺序的 Note，咱们收拢成一份给驱动的检查单。剩下的 2.8.3 和 2.8.6 两条，咱们只有跑 SMBus 或者配从机发送的时候才碰得上，所以咱们写轮询主机驱动时用不着它们，也就把它们留在前文的讲解里了。咱们写轮询驱动的话，要办的是这几件：事件处理安排在每个字节传完之前，收尾的时候按收法二走 BTF 的路子，写 STOP 和读倒数第二个数据之间把中断屏蔽了。总线上有干扰源的话，咱们给 START 到 SB 之间加超时，超时了就 SWRST 复位重来。上电后 BUSY 一直卡着的话，咱们按勘误 2.8.7 的十五步序列把引脚当 GPIO 翻一遍。总线频率要是打算跑 100 kHz 的标准模式，咱们挑 88 kHz 而不是 100 kHz，重复起始的建立时间就有富余了。这些做法背后都有手册或勘误表的原文顶着，您写自己的驱动时可以放心照办。

器件真的跑起来的表现，等咱们把要对话的器件定下来之后，会单开一页做器件的验证，到时候真板上的读数会记在那边，本页就不重复占实验槽位了，咱们在这里把去向交代清楚。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3 Table 3 Register boundary addresses"
    quotes="0x4000 5400 - 0x4000 57FF I2C1 || 0x4000 5800 - 0x4000 5BFF I2C2"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2021"
    chapter="26.6"
    quotes="The peripheral registers have to be accessed by half-words (16 bits) or words (32 bits)."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2021"
    chapter="26.6.1 I2C_CR1"
    quotes="SWRST: When set, the I2C is under reset state. Before resetting this bit, make sure the I2C lines are released and the bus is free. || PE: In master mode, this bit must not be reset before the end of the communication."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2021"
    chapter="26.6.2 I2C_CR2"
    quotes="The FREQ bits must be configured with the APB clock frequency value (I2C peripheral connected to APB). ... the maximum frequency is limited by the maximum APB frequency and cannot exceed 50 MHz"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2021"
    chapter="26.6.8 I2C_CCR"
    quotes="fPCLK1 must be at least 2 MHz to achieve Sm mode I2C frequencies. It must be at least 4 MHz to achieve Fm mode I2C frequencies. || The CCR register must be configured only when the I2C is disabled (PE = 0)."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2021"
    chapter="26.6.6 I2C_SR1"
    quotes="SB: Start condition generated. || ADDR: Address sent (master mode)/matched (slave mode). || BTF: Byte transfer finished. || BERR: Misplaced Start or Stop condition. || AF: Acknowledge failure."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2021"
    chapter="26.6.7 I2C_SR2"
    quotes="Reading I2C_SR2 after reading I2C_SR1 clears the ADDR flag, even if the ADDR flag was set after reading I2C_SR1. Consequently, I2C_SR2 must be read only when ADDR is found set in I2C_SR1."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    year="2021"
    chapter="26.4 I2C interrupts"
    quotes="SB, ADDR, ADD10, STOPF, BTF, RxNE and TxE are logically OR-ed on the same interrupt channel. || BERR, ARLO, AF, OVR, PECERR, TIMEOUT and SMBALERT are logically OR-ed on the same interrupt channel."
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="STM32F101x8/B, STM32F102x8/B and STM32F103x8/B medium-density device errata (ES096)"
    publisher="ST"
    year="2022"
    chapter="Rev 15, 2.8.1 / 2.8.2 / 2.8.4 / 2.8.5 / 2.8.6"
    quotes="Use the I2C with DMA in general, except when the Master is receiving a single byte. || Mask all active interrupts between the SET STOP and the READ data N-1 ... || Reduce the frequency down to 88 kHz or use the I2C Fast-mode ... || use the clock stretching mechanism by programming the bit NOSTRETCH=0"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="AN2824: I2C master programming examples (DMA, interrupts, polling)"
    publisher="ST"
    year="2010"
    chapter="Rev 4 (Doc ID 15021), 1.2.1"
    quotes="Due to the “Wrong data read into data register” limitation described in the device errata sheet, interrupts should be masked between STOP programming and DataN-1 reading."
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="STM32F101x8/B, STM32F102x8/B and STM32F103x8/B medium-density device errata (ES096)"
    publisher="ST"
    year="2022"
    chapter="Rev 15, 2.8.7"
    quotes="the I2C BUSY flag is set, and the I2C cannot enter master mode (START condition cannot be sent). The I2C BUSY flag cannot be cleared by the SWRST control bit, nor by a peripheral or a system reset."
  />
</ReferenceCard>
