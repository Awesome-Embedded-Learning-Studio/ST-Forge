---
title: SWD 两根线与调试端口的层次
description: SWDIO 与 SWCLK 这两根线上传的是什么、应答怎么读，调试端口寄存器 DPIDR 与 CTRL/STAT 怎么握手上电，AHB 访问端口又凭什么把调试器的读写送到芯片里任何一个地址。
chapter: 7
order: 1
tags:
  - toolchain
  - debug
  - swd
difficulty: intermediate
---

# SWD 两根线与调试端口的层次

前面几章咱们一直在芯片自己身上打转，跑的都是程序自己的读写。这一章咱们换个视角，站到芯片的外面往里看。环境篇里[装调试器和 RTT（J-Link 的在板日志通道）那一页](../../01-toolchain/jlink-rtt)给咱们列过要装哪些软件，可当时咱们没问过一个问题：调试器凭什么能读写芯片里任何一个地址，连内核停没停都管得着？这一页咱们就从线上说起，要回答的是两件事：SWDIO 和 SWCLK 这两根线上传的是什么，以及这些信号进了芯片之后，经过哪几层的路，才够到咱们在[内存映射那一章](../../03-memory/01-memory-map/02-f103-on-the-map)算过的那些地址。这一页咱们手里只有手册和原理图可以引，咱们的开发机上没接板子，需要真板才看得到的现象，咱们留了实验槽位，没跑过的咱们不编。

## 两根线叫什么：SWDIO 与 SWCLK

咱们这块 F103 的内核里集成了一个叫 SWJ-DP 的部件，RM0008（ST 给 STM32F10x 系列出的参考手册）第 31 章给它的全名，是 Serial Wire 与 JTAG 兼用的调试端口。它同时装了两套门，一套是五根线的 JTAG-DP，另一套是两根线的 SW-DP，两套门的后面接的是同一个访问端口<RefLink id="1" preview="RM0008 Rev 21, 31.3 节：SWJ-DP 结合 JTAG-DP（5 线）与 SW-DP（2 线）" />。在 SW-DP 的两根线里，SWCLK 是管节拍的时钟线，调试器在上面敲的是拍子，SWDIO 是走数据的那根线，一位一位地跟着节拍进出。复位之后默认活着的其实是 JTAG 那套门，调试器想改走 SWD 的话，就得在 TMS（JTAG 五线里的测试模式选择线，和 SWDIO 复用同一根引脚）上敲一段专门的序列，把 JTAG-DP 的门关掉、把 SW-DP 的门打开。RM0008 写的序列是三步：咱们把线拉高超过 50 个时钟周期，接着发 16 位的序列 0111100111100111（从最高位发起），然后咱们再拉高 50 个周期以上<RefLink id="2" preview="RM0008 Rev 21, 31.3.1 节：JTAG 转 SWD 的三步序列" />。所以说 SWD 只用两根线，靠的是调试器用序列关掉了多余的门，芯片的出厂配置里其实两套门都装着。

两根线用的引脚，RM0008 的表 219 给咱们交代得清楚：SWDIO 用的是 PA13，SWCLK 用的是 PA14，这两根线在所有封装上都引出了<RefLink id="3" preview="RM0008 Rev 21, 31.4.1 节，Table 219：JTMS/SWDIO=PA13，JTCK/SWCLK=PA14" />。芯片还给这几根引脚内置了上拉和下拉，SWDIO 的内部带了上拉，SWCLK 的内部带了下拉，线悬空的时候电平才不会乱跳。AN2586（ST 的 F10x 硬件入门应用笔记）的 5.3.3 节专门讲了这件事，还说有了内置的电阻，咱们就不必再外加上拉<RefLink id="4" preview="AN2586 Rev 8, 5.3.3 节：JTMS/SWDIO 内部上拉，JTCK/SWCLK 内部下拉" />。

那板上怎么接线呢。笔者拿 pdftotext（把 PDF 转成纯文本的工具）读了一遍咱们手里的 Blue Pill 原理图（社区流传的一页版），从原理图的文本里能读到，板上有个单独的四脚排针，丝印上写的就是 SWD，它的接线是 1 脚接 3.3V，2 脚接的是 SWDIO，3 脚接的是 SWDCLK（就是 SWCLK），4 脚接的是 GND。板子右侧那排二十脚的排针，末端的三脚依次是 NRST、3.3V 和 GND。所以咱们最省的接法就是四根线，对着四脚排针的 2、3、4、1 插就行，对应的线咱们列在下面了：

- 调试器的 SWDIO，接排针的 2 脚
- 调试器的 SWCLK，接排针的 3 脚（丝印写的是 SWDCLK）
- 调试器的 GND，接排针的 4 脚
- 调试器的 3.3V，接排针的 1 脚

NRST 在这四根线里其实是可有可无的，想要断点之后靠复位拉回芯片的话，就从右侧的排针再引一根 NRST 过去。原理图是社区流传的版本，板厂的原件咱们没有，拿不准的读者对着自己板子的丝印再核一遍，四脚排针旁的丝印在实物上就写着 SWD。

## 两根线上传的是什么：一次事务的三个阶段

SWD 的线上没有地址总线，也没有单独的片选，什么都是分时复用地挤在 SWDIO 这一根数据线里。Arm 在 ADIv5 规范（ARM IHI 0031F）的 B4 章给咱们写明了，一次线上的操作由两到三个阶段组成<RefLink id="5" preview="ARM IHI 0031F, B4.1.1 节：一次操作由包请求、应答、数据传输组成" />。

头一个阶段的包请求，是调试器发给芯片收的，长度固定是 8 位的。按规范 B4.1.4 节的字段表，8 位从前往后是：1 个起始位（值定的是 1）、1 位的 APnDP（0 选调试端口自己的寄存器，1 选访问端口的寄存器）、1 位的 RnW（0 写 1 读）、两位的地址 A[3:2]、1 位的偶校验、1 个停止位（恒为 0）、1 个停靠位（调试器发完要让出线，放手前把它拉到高的电平）<RefLink id="6" preview="ARM IHI 0031F, B4.1.4 节字段表：Start、APnDP、RnW、A[2:3]、Parity、Stop、Park" />。咱们按低位打头发所有的多位值，校验用的是偶校验，盖住的是 APnDP、RnW、A[3:2] 四位，起始位是恒为 1 的成帧位，咱们不把它算进校验里<RefLink id="7" preview="ARM IHI 0031F, B4.1.5 与 B4.1.6 节：低位打头，偶校验" />。RM0008 的表 223 把校验位写成“盖住前面各位的单个校验位”，咱们觉得这个措辞偏松，因为读者容易把起始位也算进去，所以咱们以 ADIv5 的字段表为准。

这个请求咱们可以拿手算过一遍。咱们想读的是调试端口的 DPIDR 寄存器（地址是 0x0，对应的 A[3:2] 就是 00），逐位算下来的结果就是下面的表：

| 位 | 值 | 咱们怎么算的 |
| --- | --- | --- |
| 起始位 | 1 | 规范定的是 1 |
| APnDP | 0 | 咱们读的是调试端口自己的寄存器 |
| RnW | 1 | 读操作 |
| A[2] | 0 | 地址 0x0 的这一位 |
| A[3] | 0 | 地址 0x0 的这一位 |
| 偶校验 | 1 | 校验盖住 APnDP、RnW、A[3:2] 四位，这里只有 RnW 一个 1，奇数个 1，校验位填 1 |
| 停止位 | 0 | 规范恒为 0 |
| 停靠位 | 1 | 发完要让线，放手前拉高 |

按线上的顺序连起来，咱们要发的就是 10100101 这样的字节（十六进制是 0xA5）。这个结果读者拿逻辑分析仪抓段现成的 SWD 波形就能对上，咱们本机抓不了，只能算到这儿了。

第二个阶段的应答，芯片一共回了咱们 3 位。规范 B4.2.1 节说 OK 应答的值是 0b001，又因为低位是打头的，线上的开头是 1，后面跟的是两个 0。表 B4-1 把三种应答给咱们列全了。请求被正常接受的是 OK，芯片还没准备好、让调试器重试的是 WAIT，请求被拒绝的是 FAULT<RefLink id="8" preview="ARM IHI 0031F, 表 B4-1 与 B4.2.1 节：OK、WAIT、FAULT 三种应答" />。真连的时候咱们大概率见到的是 WAIT，它的意思是芯片还没准备好，咱们重发同一笔事务就是了。

到了第三个阶段，才轮到数据的传输，只在应答是 OK 的时候出现，是 32 位的数据加 1 位的偶校验。读和写的方向规则咱们分开看。写请求的时候，应答和数据之间有一个换向的周期，线从芯片的手里交回调试器的手里，写完线还握在调试器的手里。读请求的时候就不用这个换向了，数据读完才有一个换向的周期，把线交回调试器的手里。线让来让去的，靠的是开头说的那根内部上拉兜着电平。

层次咱们画出来是这么一段路。图里 AHB-AP 的格子里写的 CSW、TAR、DRW 三个寄存器，咱们在正文里马上讲到，APACC 指的是发往访问端口的事务：

```mermaid
flowchart LR
    D["电脑上的调试器软件<br/>OpenOCD、J-Link 驱动"] ---|"USB"| H["调试器硬件<br/>SWDIO、SWCLK 两根线"]
    H ---|"SWD 协议"| DP["SW-DP 调试端口<br/>DPIDR、CTRL/STAT 等自己的寄存器"]
    DP ---|"APACC 事务"| AP["AHB-AP 访问端口<br/>CSW、TAR、DRW 寄存器"]
    AP ---|"AHB 主设备身份"| BUS["总线矩阵"]
    BUS --- F["Flash 0x08000000"]
    BUS --- S["SRAM 0x20000000"]
    BUS --- P["外设 0x40000000 起"]
    BUS --- C["内核区 0xE0000000 起"]
```

## 调试端口这一层：DPIDR 与 CTRL/STAT

包请求里的 APnDP 位是 0 的时候，访问就落在调试端口自己的寄存器上。这层的寄存器不多，咱们这一页只认 DPIDR 和 CTRL/STAT 两个。

DPIDR 是调试端口的身份证。RM0008 的表 226 告诉咱们，SW-DP 在地址 0x0 上挂着这个只读的寄存器，读出来的值是 0x1BA01477。RM0008 的 31.8.3 节说它对应 Cortex-M3 r1p1，还补了一句要紧的话：SW-DP 的状态机在芯片读到这个 ID 之前是不动的，而且复位之后，咱们必须走到空闲的状态再读一次 ID，否则后面的事务芯片一律报 FAULT<RefLink id="9" preview="RM0008 Rev 21, 31.8.3 与 31.8.5 节，Table 226：IDCODE=0x1BA01477，复位后先读 ID" />。

0x1BA01477 这个数咱们可以按 ADIv5 规范 B2.2.5 节的字段表自己算一遍，看每位都是什么意思<RefLink id="10" preview="ARM IHI 0031F, B2.2.5 节：DPIDR 字段 REVISION、PARTNO、MIN、VERSION、DESIGNER" />。咱们把它写成十六进制的 1BA01477，展开成二进制的 32 位，从高到低地切段，就是下面的样子：

| 字段 | 位数 | 咱们算出的值 | 它的意思 |
| --- | --- | --- | --- |
| REVISION | bits[31:28] | 1 | 修订的编号 |
| PARTNO | bits[27:20] | 0xBA | 设计者给端口编的型号 |
| 保留加 MIN | bits[19:16] | 0b0000 | MIN 是 0，说明这个端口不是精简版，功能是全的 |
| VERSION | bits[15:12] | 1 | 按规范这张表，1 就是 DPv1 架构 |
| DESIGNER | bits[11:1] | 连续计数 4、识别码 0x3B | 规范举的 Arm 例子是 0x7F×4 接 0x3B，两头一对就是 Arm |
| 恒 1 位 | bit[0] | 1 | 规范要求恒为 1，咱们算的也对上了 |

这段拆解咱们逐段核对过了，没有一处是对不上的。所以 0x1BA01477 是架构上自洽的 DPv1 端口标识，咱们拿它当连接成功的判据是有依据的。

CTRL/STAT 在地址 0x4 上，是可读可写的，调试器靠它干一件顶要紧的事，就是给芯片里的调试逻辑要电。规范 B2.2 节给了咱们四个位：bit 28 的 CDBGPWRUPREQ 和 bit 30 的 CSYSPWRUPREQ 是调试器写的上电请求，bit 29 的 CDBGPWRUPACK 和 bit 31 的 CSYSPWRUPACK 是芯片回的上电确认，复位之后四个位都归零了<RefLink id="11" preview="ARM IHI 0031F, B2.2 节：CDBGPWRUPREQ=bit28、CDBGPWRUPACK=bit29、CSYSPWRUPREQ=bit30、CSYSPWRUPACK=bit31，复位后为 0" />。握手的过程呢，就是咱们把请求位写成 1，然后反复地读，等确认位翻成 1 了才往下走。RM0008 的 31.8.4 节还提醒了咱们一个容易出错的地方：SWCLK 和内核的时钟是两个异步的时钟域，所以咱们写完 CTRL/STAT 之后，得在空闲的状态下再敲至少两个时钟周期，写进去的值才在芯片的内部生效。要是咱们写完上电的请求就立刻发下一个事务，那个事务是会失败的<RefLink id="12" preview="RM0008 Rev 21, 31.8.4 节：写事务后需两个额外 SWCLK 周期，上电请求后紧接事务会失败" />。

## 访问端口这一层：AHB-AP 凭什么够到任何一个地址

真正把读写送进芯片内部的，是叫访问端口的一层。包请求里的 APnDP 是 1 的时候，访问落在当前选中的访问端口上。RM0008 的 31.9 节告诉咱们，咱们这颗芯片里的访问端口叫 AHB-AP，它自己是 AHB 的总线主设备，直接接进了[总线矩阵那一章](../../03-memory/02-bus-matrix/)讲过的矩阵，所以它能访问数据侧的所有总线，够不着的只有取指用的 ICode 总线<RefLink id="13" preview="RM0008 Rev 21, 31.9 节：AHB-AP 是进总线矩阵的 AHB 主设备，可访问除 ICode 外的数据总线" />。这就是本页开头那个问题的答案了：调试器能读写任何一个地址，是因为它借 AHB-AP 的身份当了一回总线的主设备，跟 CPU 抢的是同一张总线的使用权。内存映射那一章咱们算过的地址在路上是原样可用的，Flash 在 0x08000000、SRAM 在 0x20000000、外设的门牌从 0x40000000 起，调试器发来的地址不需要咱们换算，就直接落在了同一条总线上。[位带](../../03-memory/01-memory-map/04-bit-band)（内存映射那一章讲过的别名地址窗口）也照常工作，规范和 RM0008 都写明了位带的事务是支持的。另一个细节咱们值得记一句：AHB-AP 的事务绕过 FPB（Flash 的补丁与断点部件），所以调试器读 Flash 时，FPB 里配的补丁对它不生效。

AHB-AP 自己有 9 个 32 位的寄存器，RM0008 的表 227 给咱们列了地址：0x00 是控制与状态寄存器 CSW，管的是传输宽度和自增的方式，0x04 是传输地址 TAR，0x0C 是数据读写的 DRW<RefLink id="14" preview="RM0008 Rev 21, 表 227：CSW=0x00、TAR=0x04、DRW=0x0C" />。咱们要读写一块内存，动作就是三步：地址是写进 TAR 的，数据走的是 DRW，宽度的自增在 CSW 里配。至于这一回选中的是哪个端口，由调试端口里的 SELECT 寄存器管，ADIv5 说 SELECT 里的 APSEL 字段选端口，APBANKSEL 的字段选端口里 256 字节寄存器窗口中的一段<RefLink id="15" preview="ARM IHI 0031F, A1 章：APSEL 选 AP，APBANKSEL 选寄存器窗口" />。咱们这块芯片的手册里只写了 AHB-AP 一种访问端口，所以咱们把 APSEL 取成 0 就够了，不用咱们操心。

读这块有个容易绊人的设计，咱们得单独说。对调试端口自己的读，应答是当次就回的。对访问端口的读却是挂起的，读的结果要等下一次的事务才带回来。咱们发完 AP 的读之后要是不想再发别的，读一次调试端口的 RDBUFF 寄存器就能把结果收回来了，RM0008 的 31.8.4 节把这套约定写得很明确<RefLink id="12" preview="RM0008 Rev 21, 31.8.4 节：AP 读挂起，结果由下一笔事务或 RDBUFF 带回" />。您以后在 OpenOCD 的源码里看到它去读 RDBUFF，就是在收这笔挂起的读。

## 这一页验证到哪儿了

咱们把边界交代清楚：这一页的每个说法都来自手册原文和原理图文本，命令和真板的输出咱们一个都拿不出来，因为咱们没在开发机上接板子，调试器的软件也没装。请求字节 10100101 和 DPIDR 的计算是手算的，算式咱们都写在正文和表格里了，您可以对着算。真正把 0x1BA01477 从线上读回来的事，得等板子接上了调试器才办得到，槽位咱们留在了下面。咱们读完 ID 之后，顺着刚才的层次去够 0xE0042000 的 DBGMCU_IDCODE，就能看到 MCU 的器件标识码，中容量器件的 DEV_ID 是 0x410（中容量是 ST 按 Flash 容量给 F103 分的类别，RM0008 定的范围是 64 到 128K，咱们这块 C8T6 的 64K 就在此列）<RefLink id="17" preview="RM0008 Rev 21, 31.6.1 节：DBGMCU_IDCODE 在 0xE0042000，中容量 DEV_ID=0x410" />，这个基址咱们在 CMSIS 的头文件 stm32f103xb.h 里也能找到定义，CMSIS 是 Arm 定的芯片支持包头文件标准。下一页[接上调试器后发生了什么](./02-what-happens-on-connect)咱们就按这个顺序，把接上调试器之后的事从头到尾走一遍。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill 接调试器，用 OpenOCD 的读寄存器命令就行）。
要观察什么：调试器连上之后，咱们读调试端口的 DPIDR。然后咱们再经 AHB-AP，去读 0xE0042000 处的 DBGMCU_IDCODE。
预期现象：咱们读 DPIDR 应当拿回 0x1BA01477，因为 RM0008 写明 SW-DP 的 ID 就是它，DPIDR 拆出来是 Arm 的 DPv1。DBGMCU_IDCODE 的低 12 位应当是 0x410，因为中容量器件的 DEV_ID 手册写的就是这个数。
手册依据：RM0008 Rev 21 的 31.8.5 节 Table 226、31.6.1 节，ADIv5 规范 ARM IHI 0031F 的 B2.2.5 节。
记录：待填的模板，咱们还没在开发板上验证过，板子也没接在咱们的机器上。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.3 SWJ debug port (serial wire and JTAG)"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.3.1 Mechanism to select the JTAG-DP or the SW-DP"
    quotes="Send the 16-bit sequence on TMS (SWDIO) = 0111100111100111 (MSB transmitted first)"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.4.1 SWJ debug port pins (Table 219)"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="AN2586: STM32F10x hardware getting started with STM32F10xxx devices"
    publisher="ST"
    year="2021"
    chapter="5.3.3 Internal pull-up and pull-down resistors on JTAG pins"
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="B4.1.1 Basic operation"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="B4.1.4 Bit order and phase fields"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="B4.1.5 Bit order, B4.1.6 Parity"
  />
  <ReferenceItem
    id="8"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="B4.2.1, Table B4-1 SWD ACK responses summary"
    quotes="the OK response of 0b001 appears on the wire as 1, followed by 0, followed by 0"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.8.3 SW-DP state machine (reset, idle states, ID code)"
    quotes="This ID code is the default Arm one and is set to 0x1BA01477 (corresponding to Cortex-M3 r1p1)"
  />
  <ReferenceItem
    id="10"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="B2.2.5 DPIDR, Debug Port Identification register"
  />
  <ReferenceItem
    id="11"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="B2.2 CTRL/STAT field descriptions"
  />
  <ReferenceItem
    id="12"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.8.4 DP and AP read/write accesses"
  />
  <ReferenceItem
    id="13"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.9 AHB-AP (AHB access port)"
    quotes="The AHB-AP is an AHB master into the Bus Matrix. Consequently, it can access all the data buses ... but the ICode bus"
  />
  <ReferenceItem
    id="14"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.9, Table 227 Cortex-M3 AHB-AP registers"
  />
  <ReferenceItem
    id="15"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="A1.2 Accessing AP registers through a DP"
  />
  <ReferenceItem
    id="17"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.6.1 MCU device ID code"
    quotes="DBGMCU_IDCODE Address: 0xE004 2000 || For medium-density devices, the device ID is 0x410"
  />
</ReferenceCard>
