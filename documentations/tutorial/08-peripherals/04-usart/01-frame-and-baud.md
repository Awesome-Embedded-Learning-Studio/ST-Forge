---
title: 一帧数据与波特率
description: 串口两根线上一个字节怎样一位一位发出去，起始位和停止位各自干什么，波特率是什么，9600 和 115200 差在哪里，115200 之下每位多长。
chapter: 8
order: 1
tags:
  - blue-pill
  - usart
difficulty: beginner
---

# 一帧数据与波特率

咱们从这一章起开始碰芯片外面的外设，头一个就是咱们板上的串口。前面几站攒下的家底，这一章全都用得上：串口的寄存器躺在[内存映射](../../03-memory/)里，咱们读写它，也就是读写地址。给它供钟的闸门，您在[时钟树那一章](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)已经拨过了，钟不开它就是死的。讲到收发状态的时候，它还要跟[异常与中断那一章](../../04-exceptions/)接上头的。这一页咱们把最底下的约定讲清，回答四个问题：两根线上一个字节是怎样发出去的，起始位和停止位是干什么用的，波特率说的到底是什么，9600 和 115200 的差别又在哪里。至于寄存器怎么配、代码怎么写，咱们放到下一页[收发状态与波特率寄存器](./02-registers)里去，这一页的正文里没有 C 代码。

## 两根线，没有钟表

串口的全名是通用同步异步收发器，RM0008 的 27.1 节给它下的定义是，它用业界标准的 NRZ 异步串行数据格式，跟外部设备做全双工的数据交换<RefLink id="1" preview="RM0008, 27.1 USART introduction：NRZ 异步串行格式，全双工" />。咱们给您白话一句，全双工说的是收和发可以同时各走各的线，异步说的是线上只有数据，没有一根时钟线跟着数据一起走的。NRZ（不归零码）说的是电平不归零，一位是高的咱们就一路读它高，是低的就读它低，线上量到的高低电平本身就是位的值。

实际干活的就两根。一根的名字是 TX，发送端的数据是从它身上送出去的。另一根的名字是 RX，接收的数据是从它身上进来的。咱们交叉着把两个设备的 TX 接到对方的 RX 上，这样两边就能对话了。RM0008 在 27.3 节交代了这两根线的空闲状态：发送器使能之后、线上没有数据要发的时候，TX 引脚是保持在高电平的<RefLink id="2" preview="RM0008, 27.3：发送器使能且无数据时 TX 引脚为高电平" />。起始位的机关全靠这句话的。

线上是没有时钟线可跟的，那接收方怎么知道每一位从哪里开始、到哪里结束呢？咱们就得提前把时刻表商量好。两边约定一个共同的节拍速度，各自用自己内部的时钟按这个速度走，这个约定好的速度就是波特率。它跟外设共用的那根总线靠地址区分不同外设，自己的节拍却不靠线传，是两边各带各的表、靠提前对表来配合的。

## 一个字节的旅行

约定好了速度，一个字节就能上路了。咱们拿最常用的配置来说，数据位取的是 8 个、停止位取的是 1 个，咱们加起来正好是十位。RM0008 的 27.3 节列出了帧的组成：传输开始之前线是空闲的，然后来的是起始位，接着走的是数据字，它是 8 位或者 9 位的、低位打头，末尾收的是 1 个的、也可以配成 2 个的停止位，这个停止位宣告的是这一帧完了<RefLink id="3" preview="RM0008, 27.3：帧由空闲、起始位、LSB 先行的数据字与停止位组成" />。27.3.1 节补了电平的细节，起始位那一段里 TX 是低电平的，停止位那一段里 TX 是高电平的<RefLink id="4" preview="RM0008, 27.3.1 USART character description：起始位低电平，停止位高电平" />。

咱们把一帧从左到右排成下面的图，每一格占的都是一个位时间的长度：

```mermaid
flowchart LR
    IDLE["空闲<br/>高电平"] --> ST["起始位<br/>低电平，1 位"]
    ST --> D0["D0<br/>低位打头"]
    D0 --> D1["D1"] --> D2["D2"] --> D3["D3"]
    D3 --> D4["D4"] --> D5["D5"] --> D6["D6"] --> D7["D7<br/>最高位"]
    D7 --> SP["停止位<br/>高电平，1 位"]
    SP --> NEXT["下一帧的起始位<br/>或者继续空闲"]
```

发送端的动作，27.3.2 节写得是很朴素的：数据从最低位起一位一位地移出 TX 引脚，每个字符的前面垫一个低电平一位长的起始位，字符的末尾收上配置好个数的停止位<RefLink id="5" preview="RM0008, 27.3.2 Transmitter：LSB 先行，起始位低电平一位时间" />。咱们拿要发的字母 A 当例子，它的编码是 0x41，二进制写开了是 01000001，低位是排在右边的。线上出现的顺序咱们就得倒过来念了，头一个发的是 1，跟着连发的五个都是 0，第七格发的是 1，末尾一格发的是 0。顺序怎么定，咱们听图里“低位打头”那一句的。

## 起始位是发令枪，停止位是收尾哨

起始位和停止位本身是不携带数据的，可它们干的活比数据位还要紧，咱们一个个说。

咱们把起始位叫做发令枪。因为线上空闲的时候是高电平，所以从高变低的这一下就是全线上独一无二的信号了，接收方一瞅见咱们说的这个下降沿，就知道有人要说话了，赶紧把自己的表按一位时间的尺度摆好，后面每一位它都按自己的表去量。假如没有起始位的话，接收方根本不知道一帧的头一位从哪里算起，数据位连成一片的高低电平就没法读了。

咱们再把停止位叫做收尾哨，它的差事咱们分开数。一件是把线抬回高电平的，空闲状态也就还回去了，这样下一帧的起始位才能再一次制造“高变低”的下降沿，咱们就能一帧一帧地重新对表，长的数据发出去也不会越走越歪的。另一件是给接收方一个检查的机会，RM0008 的 27.3.3 节写了帧错误的判定：接收方在它自己的表走到停止位该在的位置时去量电平，量到的应当是高，如果量到的是低，说明两边的表没对上或者线上的干扰太大，这一帧就报成帧错误了，FE 标志位就是由硬件置起来的<RefLink id="6" preview="RM0008, 27.3.3：停止位未在预期时刻被识别即帧错误，FE 置位" />。

对表的讲究其实比“提前约好”要多一层的。接收端并不是每一位只量一次的，它把一个位时间切成十六份来采样的。RM0008 的 27.3.3 节写了起始位的确认办法：它挑的是起始位中段的三处采样，头一回落在的是第 3、5、7 个采样点上，第二回落在的是第 8、9、10 个采样点上，咱们看到两回都量到 0，起始位才算确认通过的，RXNE（接收寄存器非空）标志也就随之置起来了，咱们一看它就知道有新数据到了。要是三处里只有两处量到的是 0，这个起始位也照样收下的，但同时置上的是 NE 噪声标志<RefLink id="7" preview="RM0008, 27.3.3：起始位按 3/5/7 与 8/9/10 采样点两轮确认，不足全 0 置 NE" />。后面的每一个数据位，它也在位时间的中段采样三次，取的是多数。这样线上一两份采样被干扰污染了，多数票还能把真值救回来的。

## 波特率就是位时间的倒数

该说速度了。波特率说的是一秒里走多少位，115200 波特说的就是一秒 115200 位。咱们把它倒过来一算，得到的就是位时间，也就是图里每一格的时长。这个数咱们是真算过一遍的，一帧十位占的时间、一秒最多能塞的字节数，咱们也一起算了出来，程序咱们放在仓库的 `.dsh/rewrite/scratch/01-frame-and-baud/` 下面，您照着敲一遍就能复现。咱们真跑过它，一次跑完就打出了两段输出，头一段算位时间的，另一段核算寄存器的分频，咱们就从位时间看起：

```bash
python3 .dsh/rewrite/scratch/01-frame-and-baud/bit_timing.py
```

```output
baud = 9600:
  1 bit        = 104.17 us
  frame(1+8+1) = 1041.67 us
  bytes/s      = 960
baud = 115200:
  1 bit        = 8.68 us
  frame(1+8+1) = 86.81 us
  bytes/s      = 11520
```

咱们把输出读给您听。115200 之下的位时间是 8.68 微秒，一帧十位走完是 86.81 微秒的工夫，一秒的额度是 11520 个字节。9600 之下的位时间是 104.17 微秒，发一个字节要花一毫秒出头的工夫，一秒的额度就只有 960 个字节了。两个数的差别到这里就很具体了，它们是同一个格式的两档速度，快的比慢的一秒多跑十二倍的字节。

那芯片怎么把 72 MHz 的总线时钟变成这个节拍呢？靠的是一个分频器。RM0008 的 27.3.4 节给了算式：发送和接收的波特率都等于 fCK 除以 16 乘 USARTDIV，这里的 fCK 是喂给这个外设的时钟，USART1 用的是 PCLK2，其余的串口用的是 PCLK1<RefLink id="8" preview="RM0008, 27.3.4 Fractional baud rate generation：Tx/Rx baud = fCK / (16 × USARTDIV)" />。咱们在[时钟树那一章](../../05-boot-and-clock/02-clock-tree/03-buses-and-prescalers)算过 PCLK2 最高 72 MHz、PCLK1 最高 36 MHz，所以同样配一个 USARTDIV，挂在 APB2 上的 USART1 能跑到别的串口的两倍速。

USARTDIV 的讲究还在后头，它是带小数的。27.3.4 节说它是一个 12 位整数加 4 位小数的定点数，装进波特率寄存器 USART_BRR 里的时候，4 位小数的最小格是十六分之一<RefLink id="9" preview="RM0008, 27.3.4：USARTDIV 为 12 位整数与 4 位分数的定点数" />。手册里自己举了一个例子，DIV_Mantissa 填的是 27、DIV_Fraction 填的是 12，也就是寄存器里写的 0x1BC，算出来的 USARTDIV 就是 27 加 12/16，咱们加一下得 27.75。咱们把几个常用的组合也真算了一遍，想配 9600 和 115200 各自该往寄存器里写什么、配出来实际是多少波特、偏差了几个百分点，咱们把分频核算那一段的输出贴在下面：

```bash
python3 .dsh/rewrite/scratch/01-frame-and-baud/bit_timing.py
```

```output
usartdiv check (fCK in MHz):
  fCK=16 MHz, want 9600: USARTDIV ideal=104.1667, BRR=0x683 (104+3/16=104.1875), actual=9598.08, error=-0.02%
  fCK=72 MHz, want 115200: USARTDIV ideal=39.0625, BRR=0x271 (39+1/16=39.0625), actual=115200.00, error=+0.00%
  fCK=36 MHz, want 115200: USARTDIV ideal=19.5312, BRR=0x138 (19+8/16=19.5000), actual=115384.62, error=+0.16%
```

中间那一行咱们是拿手册对过的。RM0008 的表 192 里，fPCLK 取 72 MHz、要配 115200 的时候，写进波特率寄存器的值正是 39.0625，误差也就做到了 0% 的水平<RefLink id="10" preview="RM0008, Table 192：fPCLK=72 MHz 配 115200，寄存器值 39.0625，误差 0%" />。最下面那一行也在表 192 里挂着号的，PCLK1 只有 36 MHz 的时候配 115200，实际得到的是 115.384 kbps，咱们自己算出来是 0.16%，手册的表 192 写的是 0.15%，差别只在舍入的口径，两边都没算错的<RefLink id="11" preview="RM0008, Table 192：fPCLK=36 MHz 配 115200，实际 115.384 kbps，误差 0.15%" />。0.16% 听上去是不算大的，可是它不是白送的，下一节咱们就说它花在了哪里。

## 9600 和 115200，差的其实是容错

咱们把两层的差别分开看。速度差了十二倍是一层，还有一层差别藏在偏差的算术里。两边的表毕竟是各走各的，发送端的实际波特率和接收端认的波特率不完全相等，这个差是会累积起来的，到一帧的后几位就表现为采样点慢慢偏出位时间的正中了。RM0008 的 27.3.5 节把偏差的来源列了四项：发送端自己的偏差、接收端量化带来的偏差、接收端振荡器的偏差、还有传输线造成的偏差，四项加起来必须小于接收端的容忍度，数据才算收对了<RefLink id="12" preview="RM0008, 27.3.5：四项偏差之和须小于接收容忍度" />。

容忍度是多大呢？它跟一帧里连续不放起始位的位数有关，因为每一次起始位都会重新对一次表的，帧越长、中间没法重新对表的位数就越多，积累的偏差也就越危险。27.3.5 节的表 193 给了数，10 位的字符长度（M 位为 0，8 个数据位加起始位加停止位）在分频的分数部分不用（DIV_Fraction 为 0）的时候，容忍的是 3.75% 上下，最宽的一档是 4.375%。分数部分用上的时候这把尺子就更紧一些了，咱们查表 194，给的是 3.33% 到 3.88%<RefLink id="13" preview="RM0008, Table 193：DIV_Fraction 为 0 时 M=0 容忍 3.75% 到 4.375%" />。咱们拿这把尺子回看刚才的数。36 MHz 配 115200 那 0.16% 的量化偏差，花掉的是容忍度的一小截，剩下的大头才轮给晶振的精度和线路。要是哪一档波特率配出来偏差大得把 3.75% 吃穿了，通信就会时好时坏的，这类现象排查的头一件事就是回头核对波特率。咱们把同一个波特率档位拿来比，主频越高的时候分得出来的格就越细，量化偏差也就跟着变小了，表 192 的注脚说的也是这件事，CPU 的时钟越低，同一个波特率配出来的准头就越差了<RefLink id="14" preview="RM0008, 27.3.4 注：CPU 时钟越低，波特率精度越差" />。

所以您在串口助手的下拉框里挑档位的时候，挑的其实是两件事的合计。挑的是速度，挑 115200 的时候能给到一秒 11520 字节，够调试打印撒开了跑的，9600 就只有一秒 960 字节了，慢但是对线路和时钟精度的要求都松。挑的也是容错，速度低了位时间就长，同样的绝对偏差占的比例就小，也就越不容易闹出帧错误来了。咱们板上的调试打印选的也是 115200。手册的算例里 72 MHz 能把量化偏差做到零（表 192 那一行），咱们模板实际跑在 64 MHz，配 115200 的量化偏差是 -0.08%，落在 3.75% 的容忍度里头，速度又是 9600 的十二倍，两头都合算的。

这一页讲的格式，咱们在哪儿能亲眼对上号呢？芯片出厂时烧在系统存储器里的引导程序走的就是串口，ST 的应用笔记 AN3155 写了它的开场：引导程序在串口线上等主机发来 0x7F 这个数据帧，一位起始位、0x7F 的八个数据位、一个偶校验位加一个停止位，收对了才回一个 0x79 的应答字节<RefLink id="15" preview="AN3155 Rev 22, 1 节：引导程序等待 0x7F 帧，起始位加偶校验加停止位" />。它的帧比咱们这页的多出一个校验位，格式的骨架是一模一样的。这门进门协议咱们在[启动模式那一页](../../05-boot-and-clock/01-from-reset-to-main/02-boot-modes)已经见过它的用法了。

波特率的表怎么配进寄存器、发一个字节软件要看哪几个状态位，这些就是下一页的事了。到了下一页，轮到咱们把寄存器讲清了。咱们把 USART_SR、USART_DR 和 USART_BRR 一个一个讲给您看，每一个的位定义都对着手册讲明白。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板就行，把咱们自己的逻辑分析仪或者示波器搭在 TX 线上的）。
要观察什么：咱们让固件从 USART1 发一个字节，把 TX 线上这一帧的波形完整录下来。
预期现象：咱们应当看到线从高电平落下去一位时间，接着八个数据位按低位打头的顺序高低相间，末尾的停止位把线抬回高电平，拿 115200 的标称一量，每一位的宽度都该落在 8.68 微秒上下。
手册依据：RM0008 的 27.3.1 和 27.3.2 节写明了帧的电平与顺序，27.3.4 节给了位时间由波特率定的算式。
记录：待填的模板，咱们还没有在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="27.1"
    quotes="The universal synchronous asynchronous receiver transmitter (USART) offers a flexible means of full-duplex data exchange with external equipment requiring an industry standard NRZ asynchronous serial data format."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3"
    quotes="When the transmitter is enabled and nothing is to be transmitted, the TX pin is at high level."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3"
    quotes="serial data is transmitted and received in normal USART mode as frames comprising: An Idle Line prior to transmission or reception, A start bit, A data word (8 or 9 bits) least significant bit first, 0.5,1, 1.5, 2 Stop bits indicating that the frame is complete"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.1"
    quotes="The TX pin is in low state during the start bit. It is in high state during the stop bit."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.2"
    quotes="data shifts out least significant bit first on the TX pin || Every character is preceded by a start bit, which is a logic level low for one bit period. The character is terminated by a configurable number of stop bits."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.3"
    quotes="A framing error is detected when: The stop bit is not recognized on reception at the expected time || The FE bit is set by hardware"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.3"
    quotes="The start bit is confirmed (RXNE flag set, interrupt generated if RXNEIE=1) if the 3 sampled bits are at 0 (first sampling on the 3rd, 5th and 7th bits finds the 3 bits at 0 and second sampling on the 8th, 9th and 10th bits also finds the 3 bits at 0)."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.4"
    quotes="Tx/ Rx baud = fCK / (16*USARTDIV) || legend: fCK - Input clock to the peripheral (PCLK1 for USART2, 3, 4, 5 or PCLK2 for USART1)"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.4"
    quotes="USARTDIV is an unsigned fixed point number that is coded on the USART_BRR register. || If DIV_Mantissa = 0d27 and DIV_Fraction = 0d12 (USART_BRR = 0x1BC), then USARTDIV = 0d27.75"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="Table 192"
    quotes="fPCLK = 72 MHz 配 115.2 Kbps：Actual 115.2，BRR 值 39.0625，误差 0%"
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="Table 192"
    quotes="fPCLK = 36 MHz 配 115.2 Kbps：Actual 115.384，BRR 值 19.5，误差 0.15%"
  />
  <ReferenceItem
    id="12"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.5"
    quotes="DTRA + DQUANT + DREC + DTCL < USART receiver tolerance"
  />
  <ReferenceItem
    id="13"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="Table 193"
    quotes="M bit = 0，NF is don't care 一栏是 4.375%，NF is an error 一栏是 3.75%"
  />
  <ReferenceItem
    id="14"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.3.4"
    quotes="The lower the CPU clock the lower will be the accuracy for a particular Baud rate."
  />
  <ReferenceItem
    id="15"
    author="STMicroelectronics"
    title="AN3155: USART protocol used in the STM32 bootloader"
    publisher="ST"
    year="2026"
    chapter="1"
    quotes="the bootloader code begins to scan the USARTx_RX line pin, waiting to receive the 0x7F data frame: a start bit, 0x7F data bits, even parity bit, and a stop bit."
  />
</ReferenceCard>
