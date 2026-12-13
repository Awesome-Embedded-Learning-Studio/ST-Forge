---
title: 接上调试器后发生了什么
description: 调试软件连上芯片那一刻的完整次序，给调试逻辑上电、读端口标识、经总线读器件标识、停核、搬寄存器各做在哪一步，以及连上之后程序为什么有时已经停住了。
chapter: 7
order: 2
tags:
  - toolchain
  - debug
  - swd
difficulty: intermediate
---

# 接上调试器后发生了什么

咱们在这一章的上一页把 SWD 的两根线和调试端口的层次走完了，还手算过读 DPIDR 的那个请求字节。这一页咱们接着往下走，要回答的是两个问题：调试软件连上芯片的那一刻，按什么顺序做了哪几件事，以及为什么连上之后程序有时已经停住了。次序咱们按两份材料来写，一份是 RM0008 Rev 21 的第 31 章。另一份是 Cortex-M3 的技术参考手册 r1p1（文档编号 ARM DDI 0337E），咱们要引的是它讲调试端口和核心调试的那两章。电脑上的部分咱们没法真跑，因为咱们的开发机上没接板子，OpenOCD 这类调试服务器咱们也没装上。环境篇里[排查调试启动的那一页](../../01-toolchain/windows/05-debugging)有一段真实跑出来的连接输出，咱们链接过去引它。比那段更完整的连接日志咱们本机拿不出来，就在页面末尾留了实验槽位，等板子接上了调试器再补。

## 连接时发生的事，连起来看

咱们把连上芯片的五件事按次序排开，就得到调试软件那一刻的完整动作表。咱们画成了一张时序图，后面的各节照着图里的次序逐段展开，图外的只有一节，咱们拿它回答为什么有时连上程序就停了。它吃透了第四步停核的开关才讲得清，所以咱们把它插在第四步和第五步之间，讲完之后咱们再回到第五步：

```mermaid
sequenceDiagram
    participant H as 电脑上的调试软件
    participant T as 芯片里的 SW-DP 与 AHB-AP
    participant C as Cortex-M3 内核
    H->>T: 写 CTRL/STAT，请求调试域与系统域上电
    T-->>H: 回读 ACK 位，确认电供上了
    H->>T: 切到 SWD，读 DPIDR
    T-->>H: 0x1BA01477，端口认明了
    H->>T: 经 AHB-AP 读 0xE0042000
    T-->>H: DBGMCU_IDCODE，器件认明了
    H->>C: 写 DHCSR，C_DEBUGEN 加 C_HALT
    C-->>H: S_HALT 置 1，内核停住了
    H->>C: 经 DCRSR 与 DCRDR 读写寄存器
```

咱们留意一下图里的一个细节：头四步都落在调试端口和访问端口这两层上，内核本身是没参与的。所以就算您的程序跑飞了、内核锁在了故障里，头四步也照样是能走通的。调试器靠的是 AHB-AP 借了总线主设备的身份直接访问，跟内核跑没跑是没有关系的。真正要内核配合的，只有停核和搬寄存器这两步而已。

## 头一步，给芯片里的调试逻辑要电

调试器连上了，可它是不能马上发事务的，因为芯片里的调试逻辑可能还没供电呢。Arm 的 ADIv5 调试接口规范在 B2.3 节里定义了两对握手信号，规范的编号是 ARM IHI 0031F。它们都住在咱们上一页讲过的 CTRL/STAT 寄存器里。bit 28 的 CDBGPWRUPREQ 请求调试域上电，bit 29 的 CDBGPWRUPACK 是电源控制器回的确认。bit 30 的 CSYSPWRUPREQ 请求系统域上电，bit 31 的 CSYSPWRUPACK 是对应的确认<RefLink id="1" preview="ARM IHI 0031F, B2.3 节，Table B2-12：两对电源握手信号的位定义" />。握手的做法就是上一页说过的那套：调试器把两个请求位写成了 1，然后反复地读回，等两个确认位都翻成 1 了才往下走。规范还写了，电源控制器在请求挂着的期间必须一直维持供电，不能供了一半就撤。

上电请求写完了之后，时序上还有个小小的讲究。RM0008 的 31.8.4 节提醒过，SWCLK 和内核时钟是两个异步的时钟域，写事务之后要再敲至少两个空闲周期的 SWCLK，写进去的值才在芯片内部生效。所以上电请求后面紧跟着发下一个事务，是会失败的<RefLink id="2" preview="RM0008 Rev 21, 31.8.4 节：写事务后需两个额外 SWCLK 周期" />。您以后读 OpenOCD 的源码，看到它连上了之后有一小段的轮询和等待，多数等的就是两个确认位翻上来。

## 第二步，认端口：读 DPIDR

电供上了，调试器接下来要确认的，是对面挂的是不是它以为的那个端口。这一步就是[上一页](./01-swd-protocol)手算过的那个请求：切换 JTAG 到 SWD 的序列发完了，调试器走到空闲的状态，然后读地址 0x0 上的 DPIDR，期望读回来的值是 0x1BA01477。咱们跟 Arm 的规范和 OpenOCD 的日志走，把它的名字叫作 DPIDR。咱们翻 RM0008 的 31.8 节，手册里写的是 ID CODE，说的其实是同一个寄存器。RM0008 的 31.8.3 节写了这步为什么躲不开：SW-DP 的状态机在芯片读到这个 ID 之前是不动的，而且复位之后必须到空闲状态读一次 ID，否则后面的事务一律报 FAULT<RefLink id="3" preview="RM0008 Rev 21, 31.8.3 与 31.8.5 节：复位后先读 ID，否则报 FAULT" />。0x1BA01477 怎么拆成版本号、型号和 Arm 的识别码，上一页已经逐字段算过一遍了，这里咱们不重复，只补一句它的用途：这个值就是连接成功与否的判据，读回来的数对不上，调试软件马上就知道是线没接对了，或者芯片出了别的问题。

## 第三步，认芯片：经访问端口读器件标识

端口认明了，可它后面挂的是哪颗芯片，调试器还是不知道的。这一步就要用到 AHB-AP 了。上一页咱们说过的，AHB-AP 是接进总线矩阵的 AHB 主设备，数据侧的地址它都够得着。咱们把它的用法串一遍：调试器在 CSW 里配好了传输宽度，把 0xE0042000 写进了 TAR，然后读了 DRW，就拿到了 DBGMCU_IDCODE 这个寄存器的值<RefLink id="4" preview="RM0008 Rev 21, 31.9 节与表 227：CSW、TAR、DRW 三步完成一次内存读" />。

RM0008 的 31.6.1 节给了这个寄存器的字段：低 12 位是 DEV_ID，也就是咱们说的器件标识，咱们这块中容量的 F103 是 0x410。高 16 位是裸片的修订号 REV_ID，中容量器件的 0x2003 对应修订 1、2、3、X 或 Y<RefLink id="5" preview="RM0008 Rev 21, 31.6.1 节：DBGMCU_IDCODE 在 0xE0042000，DEV_ID 中容量为 0x410" />。手册的原话值得给您引一句：调试器认芯片，只该用 DEV_ID 的这 12 位来判，REV_ID 只能当个参考罢了。咱们常用的 OpenOCD 就照手册写的办法办的，它认芯片靠的就是这个数，对不上它就报识别失败了。

这一读还有个方便的地方。RM0008 在 31.6.1 节写了，咱们读这个标识码有三条路可走，JTAG、SW 和用户软件的路都读得到，而且芯片处在系统复位的期间照样能读<RefLink id="5" />。所以其实哪怕芯片被按住了复位，调试器也能认出它的身份。很多烧录工具能在复位的状态下读出芯片型号，靠的就是手册写的这个特点。

对访问端口的读是挂起的，结果要等下一笔事务才带回来，收尾靠读调试端口的 RDBUFF，这也是咱们上一页讲过的约定。至此调试器把线上、端口、芯片三层都认过了，连接的认路部分就走完了。

## 第四步，停核：写 DHCSR

认路走完了，调试器通常接着干一件您直接感觉得到的事，就是让内核停了下来。停核的开关住在核心调试寄存器里，RM0008 的 31.10 节列了四个。它们的访问方式跟普通外设不一样：电脑上的调试器经 AHB-AP 访问，芯片上的用户程序则走内核自己的私有外设总线<RefLink id="6" preview="RM0008 Rev 21, 31.10 节，Table 228：DHCSR、DCRSR、DCRDR、DEMCR 四个核心调试寄存器" />。

真正让内核停下的是 DHCSR，地址 0xE000EDF0。Cortex-M3 技术参考手册的 10.1.1 节写明了做法：调试器把 C_DEBUGEN 和 C_HALT 两个位写成 1，内核停下之后把 S_HALT 位置成了 1 作为回执<RefLink id="7" preview="ARM DDI 0337E, 10.1.1 节：置 C_DEBUGEN 与 C_HALT 停核，S_HALT 作回执" />。写这个寄存器是有个门槛的，手册 10.2.1 节的位表写得清楚：高 16 位必须写调试密钥 0xA05F，密钥不对的话整次写入就被忽略了。C_HALT 只有在 C_DEBUGEN 为 1 的时候才被理会。还有一条边界值得咱们记下，C_DEBUGEN 是只能由 AHB-AP 写的，芯片上的程序自己改不动它<RefLink id="8" preview="ARM DDI 0337E, 10.2.1 节，Table 10-2：DBGKEY=0xA05F，C_DEBUGEN 仅 AHB-AP 可写" />。技术参考手册的 10.3 节给了一个可以直接照做的例子：往 DHCSR 写 0xA05F0003，密钥 0xA05F 占了高 16 位，低两位正好就是 C_HALT 加上了 C_DEBUGEN，然后轮询着等 S_HALT 翻了上来<RefLink id="9" preview="ARM DDI 0337E, 10.3 节：写 0xA05F0003 停核的完整例子" />。您在调试软件里点了一下暂停，落到硬件上就是这么一次写。

## 为什么有时连上程序就停了

了解了停核的开关之后，连上就停这件事就能解释了。咱们把手册里的三类原因摆在一起看。

头一类是最直白的，是调试器自己要求停的。您在调试配置里选了 halt 类的复位方式时，调试软件连上了之后会主动把 C_HALT 写成 1，程序自然就停着等您了。这是软件自己的选择，手册层面的依据就是上一节那一次 0xA05F0003 的写。

第二类是向量捕获的机制在起作用。DEMCR（地址 0xE000EDFC）的 bit 0 叫 VC_CORERESET，手册给它的说明是：发生内核复位时，把跑着的系统停下来<RefLink id="10" preview="ARM DDI 0337E, 10.2.4 节，Table 10-4：VC_CORERESET 为复位向量捕获" />。RM0008 的 31.11 节把这类用法推成了推荐的做法：调试器在系统复位期间就连上去，把核心调试寄存器配成了取复位向量时停核，然后放开了复位，内核一条指令都没执行就停住了，调试器由此拿到一个干净的起点<RefLink id="11" preview="RM0008 Rev 21, 31.11 节：系统复位下连接，在取向量处停核是推荐做法" />。手册还补了一个细节，向量捕获是半同步的，内核只能在指令的边界上停，所以真触发时它停在异常处理函数的第一条指令上。下次您连上之后发现 PC 停在了 Reset_Handler 里，就是这套机制干的。

第三类是最容易让人困惑的，是上一场调试留下的开关还没关掉。RM0008 在 31.10 节特意加了一条注：核心调试的四个寄存器不吃系统复位，只有重新上电了才被清掉<RefLink id="6" />。技术参考手册 10.2.1 节的位表也写了，C_HALT 在内核复位时是清零的，可 C_DEBUGEN 是不在此列的，DEMCR 整个寄存器同样只认的是上电复位<RefLink id="8" /><RefLink id="10" />。咱们把它们连起来，现象就通了：您上一次调试会话开了 C_DEBUGEN、设了断点，然后直接按了板子的复位键，系统复位把程序拉回了开头，可调试使能和断点比较器还是留着的，程序一跑到断点就照样停了下来，哪怕调试器这会儿是根本没连着的。想让板子回到干净的独立运行，重新上电是比按复位键可靠的。

## 第五步，停稳了搬寄存器

内核停住了，调试器要读 R0 到 xPSR 这些寄存器的话，走的就不是普通的内存读了。核心调试寄存器里有一对搬运工：DCRSR（地址 0xE000EDF4）指名要搬谁，DCRDR（地址 0xE000EDF8）放搬进搬出的数据<RefLink id="6" />。DCRSR 是个只写的 17 位寄存器，bit 16 的 REGWnR 定方向，写的时候是 1，读的时候是 0，低 5 位的 REGSEL 定寄存器的编号。手册 10.2.2 节的编号表咱们给您摘了要紧的几行：0 到 14 对应 R0 到 R14，0b10000 对应的是 xPSR，0b10001 对应的是 MSP，0b10010 对应的是 PSP<RefLink id="12" preview="ARM DDI 0337E, 10.2.2 节，Table 10-3：REGSEL 编号与 REGWnR 方向位" />。

搬运是有握手的。调试器写完了 DCRSR，内核就去做真正的寄存器读写，这期间 DHCSR 的 S_REGRDY 位是 0，等它翻成 1 了才表示这一趟搬完。调试器然后读了 DCRDR 拿数据，或者写了 DCRDR 改寄存器的值。技术参考手册 10.3 节的例子把次序排得很清楚：咱们停了核，等 S_HALT 置了 1，往 DCRDR 写了值，再往 DCRSR 写了寄存器的编号<RefLink id="9" />。读寄存器就是把方向反了过来再走一遍。内核寄存器只有停了核才搬得动，内存倒是两便的，不管咱们停没停核，都能经 TAR 和 DRW 读写的。所以调试器改一个外设寄存器、看一块 SRAM，用的是上一页讲的 AHB-AP 三步，而用不着停核。

## 这一页验证到哪儿了

咱们把边界交代清楚。这一页的每个说法都来自 RM0008 Rev 21、Cortex-M3 技术参考手册 r1p1 和 ADIv5 规范的原文，写的时候咱们在可检索的手册文本里逐条 grep 到了原句。真正的开发板上跑的部分，咱们本机现在的条件是没接板子、没装调试服务器，所以完整的连接日志咱们拿不出来。环境篇[排查调试启动那一页](../../01-toolchain/windows/05-debugging)真跑过一次 OpenOCD 的连接，打印里有 ST-Link 的版本号和 Target voltage 两行，物理层通不通的判断，咱们看的就是那两行，链接咱们放在这一页开头那段了。至于更完整的连接日志，端口上电、读 ID、认芯片、停核各打印什么，咱们留了下面的槽位，等板子接上了再补。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill 接上了调试器，咱们跑一次 OpenOCD 的连接命令就行）
要观察什么：咱们跑一次完整的连接，把 OpenOCD 从启动到连上打印的全部日志原样留下来，对着这一页的五步次序逐行认领。
预期现象：日志里应当能看到调试器读 ID、识别出芯片的过程，选了 halt 类复位的话还会打印内核已停之类的信息，因为手册写明的停核路径就是这些步骤。
手册依据：RM0008 Rev 21 的 31.6.1、31.10、31.11 节，Cortex-M3 技术参考手册 r1p1 的 10.1 与 10.3 节，ADIv5 规范 ARM IHI 0031F 的 B2.3 节。
记录：待填的模板，咱们还没在开发板上验证过，板子也没接在咱们的机器上。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0 to ADIv5.2 (ARM IHI 0031F)"
    publisher="Arm"
    year="2020"
    chapter="B2.3 System and debug power control behavior, Table B2-12"
    quotes="CDBGPWRUPREQ is the signal from the debug interface to the power controller || The power and clock controller must honor CDBGPWRUPREQ for as long as it is asserted"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.8.4 DP and AP read/write accesses"
    quotes="the two extra clock cycles ... are required before the internal values take effect"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.8.3 SW-DP state machine (reset, idle states, ID code)"
    quotes="This ID code is the default Arm one and is set to 0x1BA01477 (corresponding to Cortex-M3 r1p1)"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.9 AHB-AP (AHB access port), Table 227"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.6.1 MCU device ID code"
    quotes="Only the DEV_ID[11:0] should be used for identification by the debugger/programmer tools || It is even accessible while the MCU is under system reset || For medium-density devices, the device ID is 0x410 || 0x2003 = Revision 1, 2, 3, X or Y"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.10 Core debug, Table 228"
    quotes="these registers are not reset by a system reset. They are only reset by a power-on reset"
  />
  <ReferenceItem
    id="7"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="10.1.1 Halt mode debugging"
    quotes="The debugger can halt the core by setting the C_DEBUGEN and C_HALT bits ... The core acknowledges when halted by setting the S_HALT bit"
  />
  <ReferenceItem
    id="8"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="10.2.1 Debug Halting Control and Status Register, Table 10-2"
    quotes="Debug Key. 0xA05F must be written whenever this register is written || [0] C_DEBUGEN ... can only be written by AHB-AP and not by the core"
  />
  <ReferenceItem
    id="9"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="10.3 Core debug access example"
    quotes="Write 0xA05F0003 to the Debug Halting Control and Status register. This enables debug and halts the core || Wait for the S_HALT bit ... to be set"
  />
  <ReferenceItem
    id="10"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="10.2.4 Debug Exception and Monitor Control Register, Table 10-4"
    quotes="[0] VC_CORERESET Reset Vector Catch. Halt running system if Core reset occurs || This register is not reset on a system reset"
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008: STM32F10xxx reference manual"
    publisher="ST"
    year="2021"
    chapter="31.11 Capability of the debugger host to connect under system reset"
    quotes="It is highly recommended for the debugger host to connect (set a breakpoint in the reset vector) under system reset || the core will immediately halt without having executed any instructions"
  />
  <ReferenceItem
    id="12"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1 (ARM DDI 0337E)"
    publisher="Arm"
    year="2006"
    chapter="10.2.2 Debug Core Register Selector Register, Table 10-3"
    quotes="[16] REGWnR Write = 1, Read = 0 || 5b10000 = xPSR/Flags || 5b10001 = MSP (Main SP) || 5b10010 = PSP (Process SP)"
  />
</ReferenceCard>
