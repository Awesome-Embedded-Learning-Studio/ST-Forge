---
title: 开漏、上拉与地址
description: I2C 两根共享线上怎样挂好几个器件，线为什么要开漏加上拉电阻，器件地址是什么，地址字节末尾的读位和写位各是什么。
chapter: 8
order: 1
tags:
  - blue-pill
  - i2c
difficulty: intermediate
---

# 开漏、上拉与地址

咱们在[串口的帧格式那一页](../04-usart/01-frame-and-baud)碰过的是点对点的连法，两个设备各占两根线的 TX 和 RX，再想多挂一个器件的话，咱们就得再要两根线。这一章咱们换一种连法，两根线就够了，挂上去的器件却不止一个，谁想说谁开口嘛，咱们管这个总线叫 I2C。它的名字源自 inter-integrated circuit，RM0008 的 26.1 节介绍说，它是微控制器和 I2C 串行总线之间的接口，标准模式的上限是 100 kHz，快速模式的上限是 400 kHz<RefLink id="1" preview="RM0008, 26.1 I2C introduction：标准模式最高 100 kHz，快速模式最高 400 kHz" />。这一页咱们回答四个问题，两根线怎样挂好几个器件？线为什么要做成开漏再加上拉电阻？器件地址是什么？地址字节末尾的读位和写位各是什么？寄存器怎么配的话，咱们放到下一页[一次寄存器读写](./02-register-write-read)里去。

这两根线各有自己的名字，SDA 管的是数据，SCL 管的是时钟。RM0008 的 26.3 节说，接口就是靠一个数据引脚 SDA 和一个时钟引脚 SCL 接到总线上的<RefLink id="2" preview="RM0008, 26.3 I2C functional description：接口由数据引脚 SDA 和时钟引脚 SCL 接到总线" />。跟串口不一样的地方在时钟这一头，I2C 的时钟也是走线的，节拍是主机从 SCL 送出来的，从机也就不用自己揣一块表了，这一点比串口省心多了。咱们还得多提醒一句，这两根线的输出是开漏的，高电平得靠外面的上拉电阻抬起来，咱们就把为什么这样设计当作这一页的主线之一。

## 两根线怎样挂好几个器件

总线这个词咱们在[内存系统](../../03-memory/)里见过，芯片内部的外设全挂在 AHB 和 APB 上，靠各自的地址区分谁是谁，I2C 总线是同样的思路搬到了芯片外面，只是外面的线换成了两根裸露的铜线，挂在上面的器件个个都能往上送数据。主机的角色咱们留给 STM32 自己当，发起传输和生成时钟的活都归它干，RM0008 的 26.3 节在通信流程里写明了这一点，主模式下的接口发起数据传输并生成时钟信号<RefLink id="3" preview="RM0008, 26.3.1：主模式下接口发起传输并生成时钟，起始和停止条件由软件产生" />。挂在总线上的其余器件是从机，平时它们是一声不吭的，等主机报地址了才张口。主机怎么挑中一排从机里的某一个，这个问题咱们放到讲地址的部分细说。眼下咱们要处理的问题更要紧，这么多器件同时连着两根线的时候，要是两个器件闹别扭了，一个要线上是高的，另一个偏要线上是低的，线上的电平就得听谁的了。串口碰不上这样的局面，因为它的 TX 只从自己这一头出来，接的也只是对方的 RX，往同一根线上写的没有第二个人。I2C 的 SDA 上挂着一排器件，能驱动这根线的人可不止一个，线上的电平就得有个说理的办法。

## 推挽会打架，开漏不打架

咱们回到 GPIO 输出引脚的内部结构上看。RM0008 的 9.1.8 节画了输出级的电路，推挽模式下输出寄存器的 0 会导通 N-MOS 管把引脚拉到低，输出寄存器的 1 会导通 P-MOS 管把引脚拉到高<RefLink id="4" preview="RM0008, 9.1.8 Output configuration：写 0 导通 N-MOS，写 1 导通 P-MOS" />。一个人用它的时候很好，两个人同时用就出事了。假如器件甲写的是 1，器件乙写的是 0，甲的 P-MOS 就从 VDD 往线上灌电流，乙的 N-MOS 又从线往地抽电流，两个管子串成了一条从电源到地的短路通道，电流的大小只受管子内阻的限制。这样的接法，线上的电平说不准，管子烧掉也是可能的。

I2C 的解法是把输出级的上半边收走了。9.1.8 节写了开漏模式的动作，输出寄存器写 0 的时候 N-MOS 导通把引脚拉低，写 1 的时候引脚进高阻态，高阻态咱们可以这么理解，就是引脚自己不拉高也不拉低、把抬线的活交给了上拉电阻的状态，P-MOS 是从来都不导通的<RefLink id="4" />。所有的器件都这么接，线上的低电平就是某一个器件往下拉的，线上的高电平是所有器件一起撒手的结果。咱们不看拉线的动作，看的只是结果，谁都不拉线的话，线就是高的，只要有一个人拉线了，线马上就是低的。两个器件意见不合的时候，线只会是低的，这样的线上咱们看不到谁跟谁打架，因为高电平这一头没有使劲的人在。

高电平既然没人管了，抬线的活就得有人来干。这个抬线的人是接在 SDA 和 SCL 到电源之间的上拉电阻，数据手册图 32 的测量电路里画的就是它，图上给它的记号是 Rp<RefLink id="5" preview="数据手册 5.3.16 图 32：Rp 为外部上拉电阻" />。这里咱们还得多看一眼，GPIO 配成复用开漏时片内的弱上拉是不工作的，RM0008 的 9.1.9 节在复用功能配置里写了弱上拉和弱下拉都被禁用<RefLink id="6" preview="RM0008, 9.1.9：复用功能配置下弱上拉、弱下拉被禁用" />。所以上拉电阻必须外接，片内那个是凑不了数的。

开漏还带来一个顺手的好处，拉线的事多个器件都干得了，这样的线天然做的是与运算，咱们看它的行为，任一器件拉低了线就是低，谁都不拉的时候它才是高，跟与门的行为是一样的。所以几个主机同时想占用总线的时候，咱们拿它来裁谁让谁也使得上，这套仲裁的细节咱们这页不展开，只提 26.3.1 节的一句话，接口默认的身份是从模式，起始条件一发出去它就自动切到主机这边了，要是争总线没争赢、或者停止条件发出去了，接口就又退回从模式了<RefLink id="3" />。Blue Pill 上咱们自己就是主机，平时这套机制是轮不到出场的。

::: warning
STM32F103 的 SDA 和 SCL 引脚并不是严格的开漏。数据手册 5.3.16 节说明了限制，引脚配成开漏的时候，接在引脚和 VDD 之间的 P-MOS 被禁用了，不过管子还在那里<RefLink id="7" preview="数据手册 5.3.16：F103 的 SDA、SCL 不是真开漏，P-MOS 禁用但仍存在" />。正常用法下它是不导通的，跟真开漏是等效的，咱们只要别把这个引脚挪去做别的用途就行。
:::

## 上拉电阻多大合适

上拉电阻的大小是有讲究的，咱们从充放电的过程算给您看。线被放开的那一刻，电流只能从电源经过 Rp 给线上的电容 Cb 充电，充电的快慢由 Rp 乘 Cb 决定。Cb 是线上所有器件引脚电容加上走线电容的总和，数据手册表 41 给的单线容性负载上限是 400 pF<RefLink id="8" preview="数据手册 5.3.16 表 41：单线容性负载上限 400 pF" />。电阻选大了充电就慢下来，线爬坡爬得磨磨蹭蹭的。电阻选小了充电是快了，可是拉低的那根管子要灌进去更多电流，灌多了又会顶到引脚的电流上限。

充电的曲线是指数形的，数据手册图 32 的注写了测量点取在 0.3 倍 VDD 和 0.7 倍 VDD<RefLink id="5" />。咱们拿 0.3 和 0.7 两个电平点把上升时间算出来，充电时线上的电压是 VDD 乘 1 减去 e 的负 t 次幂（这里的 t 就是 Rp 乘 Cb），从 0.3 倍爬到 0.7 倍用的时间等于 Rp 乘 Cb 再乘 ln(7/3)，系数咱们算出来是 0.8473。咱们把这个算式写成了小程序，放在仓库的 `.dsh/rewrite/scratch/01-open-drain-and-address/` 下面，您照着敲一遍就能复做：

```bash
python3 .dsh/rewrite/scratch/01-open-drain-and-address/rise_time.py
```

```output
系数 ln(7/3) = 0.8473
      Rp       Cb    tr = 0.8473*Rp*Cb
   4.7kΩ     50pF              199 ns
   4.7kΩ    400pF             1593 ns
  10.0kΩ     50pF              424 ns
  10.0kΩ    400pF             3389 ns
```

咱们把这些数跟数据手册表 41 的上限对一对。标准模式允许的上升时间最大是 1000 ns，快速模式的上限是 300 ns<RefLink id="8" />。咱们按短走线来估，线上电容几十 pF 的量级，4.7 kΩ 算出来的数差不多 200 ns，两种模式都过得了。换 10 kΩ 的话就到了 400 多 ns，标准模式是够用的，快速模式就悬了。电容拉到 400 pF 的上限时，4.7 kΩ 都要冲破 1500 ns 了，标准模式也保不住了，这时候咱们只能减电阻、减线长或者降时钟。咱们把这个估计的边界交代清楚，咱们算出来的只是量级，Cb 是估的，系数里还假设了线上没有串保护电阻，真实的数字得拿示波器量。

数据手册的表 42 还给咱们留了一个参照，fPCLK1 用 36 MHz 而上拉用 4.7 kΩ 的时候，100 kHz 对应的时钟控制寄存器值是 0x00B4，400 kHz 对应的是 0x801E<RefLink id="9" preview="数据手册 5.3.16 表 42：4.7 kΩ 上拉下各时钟频率对应的 I2C_CCR 值" />。手册推荐 400 kHz 的那几行都按快速模式配（最高位是 1），这个跟上升时间的对照是对得上的，因为快速模式对爬坡的要求更苛，主机得等线真的爬上去了才判断。这组值里 100 kHz 那个咱们下一页配寄存器的时候直接拿来用，400 kHz 那个您记在表里当参照，等您真把总线跑到快速模式的时候再翻回来看它。

## 器件地址是什么

总线共享的问题咱们解决了，还剩报名字的问题。主机想把数据送给其中某一个器件的话，就得在总线上报出它的名字，这个名字就是器件地址。地址在哪个位置上报呢，RM0008 的 26.3.1 节写了，起始条件之后跟着的头一个字节装的就是地址，七位模式占的是一个字节，十位模式占的是两个字节<RefLink id="10" preview="RM0008, 26.3.1：起始条件后的首字节装地址，按字节 MSB 先行传输" />。咱们平时说的 7 位地址是 0 到 127 之间的一个数，具体值是器件自己定的，一般是传感器或者存储器的数据手册里印着的那一页，有的器件还能拿引脚把地址挑几个档。

从机那头是怎么认领的，咱们到 RM0008 的 26.3.2 节找流程，咱们在流程里看到从机一检测到起始条件就把 SDA 线上的地址收进移位寄存器，然后拿它跟本接口的地址寄存器 OAR1 比，OAR2（接口的第二个地址寄存器，配了它一颗芯片就能应答两个地址）使能了也拿来比，广播地址（手册里叫 General Call）使能了也一并比<RefLink id="11" preview="RM0008, 26.3.2：地址移入移位寄存器后与 OAR1、OAR2、广播地址比较" />。比中了的那个从机拉低 SDA 应答一下，其余的接着装聋作哑。所以咱们想挂几个器件都行，前提是它们的地址不重号，重号了主机一报地址，两个器件就同时应答了，数据也就搅在一起了。

## 读一位和写一位

地址字节里还藏着一位管方向的。您在 RM0008 的 26.3.3 节能读到这样的流程，主机想进发送模式的话，就把从机地址的最低位清零发出去，想进接收模式的话，就把地址的最低位置成 1<RefLink id="12" preview="RM0008, 26.3.3：七位模式下地址最低位为 0 进发送模式，为 1 进接收模式" />。这个最低位平常的名字是读写位，写的是 0，读的是 1。写的意思是主机接着发数据给从机，读的意思是从机接着发数据给主机。您在器件手册里看到 0x68 这个地址的话，写它的时候总线上那个字节就成了 0x68 左移一位后的值，末位补的是 0，也就是 0xD0 了，读的时候末位补的是 1，得到的是 0xD1。很多驱动代码里做的是地址左移一位再或上一个方向位，干的就是这一步。

## 一次写事务的全貌

上面这些零件咱们现在拼成一次完整的写事务。头一步造的是起始条件，动手的是主机，造的办法是让 SDA 在 SCL 为高的时候从高掉下来，跟着发出的字节装的是七位地址加一位写位，每一位按最高位（MSB）在前的顺序送出去，从机应答了一声，接着主机发一个字节的数据，从机再应答了一次，末了主机造一个停止条件收尾。咱们把字节顺序画成图：

```mermaid
flowchart LR
    S["起始条件<br/>SCL 高时 SDA 拉低"] --> A["地址字节<br/>7 位地址 + 写位(0)"]
    A --> ACK1["从机应答<br/>第 9 个脉冲从机拉低 SDA"]
    ACK1 --> D["数据字节<br/>MSB 先行"]
    D --> ACK2["从机应答"]
    ACK2 --> P["停止条件<br/>SCL 高时 SDA 抬高"]
```

应答这一步咱们解释一句。您在 RM0008 的 26.3.1 节能读到，一个字节的 8 个时钟走完之后跟着第 9 个时钟脉冲，应答位是接收方在这个脉冲里发给发送方的<RefLink id="10" />。应答的动作是接收方把 SDA 主动拉低一下，因为线平时是被上拉抬成高的，拉低了才有信息量。从机没应答的时候，线就停在高处了，主机据此就知道这一轮的报地址没人应。每一位的发送顺序是最高位打头，这也是 26.3.1 节写明的，数据和地址都按 8 位的字节传输，打头的是 MSB<RefLink id="10" />。至于读完之后的事，主机反过来收数据的那一套，咱们在下一页[一次寄存器读写](./02-register-write-read)里接着走。

## 走到 ModernCPP 那边去

同一个站的内容，ModernCPP 教程那边也备了一份，路径在[它的 I2C 站](https://awesome-embedded-learning-studio.github.io/Tutorial_AwesomeModernCPP/vol8-domains/embedded/f103/05-i2c/)。咱们去看过，那边眼下的 I2C 站还是个占位页，您现在过去看不到多少内容，等它写成了再对照着读不迟。

## 本章后面还剩什么

下一页咱们在 F103 的寄存器上把这套协议的一次读写走完。再往后的一页讲控制器寄存器和状态标志，勘误表里 I2C 的条目也不少，写驱动之前您值得过一遍它们。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们把逻辑分析仪接上去量波形就行）。
要观察什么：咱们在 SDA 和 SCL 各接一个 4.7 kΩ 的上拉，咱们触发一个起始条件，量一量 SDA 从 0.3 倍 VDD 爬到 0.7 倍 VDD 用了多长时间。
预期现象：咱们量到的上升时间应当落在几十到几百纳秒的量级，跟咱们本机算的 4.7 kΩ 加几十 pF 的估计在同一档，理由是充电的快慢由 Rp 乘 Cb 决定。
手册依据：数据手册 DS5319 的 5.3.16 节表 41 与图 32，上升时间的测量点取的是 0.3 和 0.7 倍 VDD。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    chapter="26.1"
    quotes="The I2C bus interface serves as an interface between the microcontroller and the serial I2C bus. It supports the standard mode (Sm, up to 100 kHz) and Fm mode (Fm, up to 400 kHz)."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    chapter="26.3"
    quotes="The interface is connected to the I2C bus by a data pin (SDA) and by a clock pin (SCL)."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    chapter="26.3.1"
    quotes="In Master mode, the I2C interface initiates a data transfer and generates the clock signal. By default, it operates in slave mode. The interface automatically switches from slave to master, after it generates a START condition."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    chapter="9.1.8"
    quotes="Open Drain Mode: A “0” in the Output register activates the N-MOS while a “1” in the Output register leaves the port in Hi-Z (the P-MOS is never activated)"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/x8B data sheet"
    publisher="ST"
    chapter="5.3.16 图 32"
    quotes="Rs = Series protection resistors, Rp = Pull-up resistors. Measurement points are done at CMOS levels: 0.3 VDD and 0.7 VDD."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    chapter="9.1.9"
    quotes="The weak pull-up and pull-down resistors are disabled.（复用功能配置下）"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/x8B data sheet"
    publisher="ST"
    chapter="5.3.16"
    quotes="the I/O pins SDA and SCL are mapped to are not “true” open-drain. When configured as open-drain, the PMOS connected between the I/O pin and VDD is disabled, but is still present."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/x8B data sheet"
    publisher="ST"
    chapter="5.3.16 表 41"
    quotes="tr(SDA)/tr(SCL) 标准模式最大 1000 ns，快速模式最大 300 ns || Cb 容性负载每线最大 400 pF"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/x8B data sheet"
    publisher="ST"
    chapter="5.3.16 表 42"
    quotes="fPCLK1 = 36 MHz, VDD_I2C = 3.3 V, RP = 4.7 kΩ：400 kHz 对应 I2C_CCR 0x801E，100 kHz 对应 0x00B4"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    chapter="26.3.1"
    quotes="Data and addresses are transferred as 8-bit bytes, MSB first. The first byte(s) following the start condition contain the address. A 9th clock pulse follows the 8 clock cycles of a byte transfer, during which the receiver must send an acknowledge bit to the transmitter."
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    chapter="26.3.2"
    quotes="As soon as a start condition is detected, the address is received from the SDA line and sent to the shift register. Then it is compared with the address of the interface (OAR1) and with OAR2 (if ENDUAL=1) or the General Call address (if ENGC = 1)."
  />
  <ReferenceItem
    id="12"
    author="STMicroelectronics"
    title="RM0008 reference manual"
    publisher="ST"
    chapter="26.3.3"
    quotes="To enter Transmitter mode, a master sends the slave address with LSB reset. To enter Receiver mode, a master sends the slave address with LSB set."
  />
</ReferenceCard>
