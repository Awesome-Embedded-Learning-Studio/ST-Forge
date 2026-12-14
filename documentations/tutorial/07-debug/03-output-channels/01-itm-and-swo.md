---
title: ITM 与 SWO 跟踪
description: 串口被占的时候调试输出还能从哪儿走。这一页咱们跟着手册把 ITM 的 32 个激励端口、TPIU 的 SWO 引脚和 Manchester、NRZ 两种编码走一遍，再看靠调试器、速度和缓冲的三条限制。
chapter: 7
order: 1
tags:
  - toolchain
  - debug
difficulty: intermediate
---

# ITM 与 SWO 跟踪

前面几站的调试输出走的都是串口，或者环境篇里[装调试器和 RTT 那一页](../../01-toolchain/jlink-rtt)配置的 J-Link RTT。可是咱们手上的 F103C8T6 只有三路 USART，工程一大了起来，串口往往就被传感器或者上位机占掉了，这时候咱们的调试输出又能从哪儿走呢，这就是咱们这一页要答的问题。咱们的主角是芯片里的一个部件，它的名字叫 ITM，咱们查到的全名是 Instrumentation Trace Macrocell（仪表跟踪单元），可以把这东西理解成芯片给调试器专设的输出口。它把数据交给了 TPIU，TPIU 的全名是 Trace Port Interface Unit（跟踪端口接口单元），数据再从一根叫 SWO 的引脚发了出去。这一页咱们手里只有手册可以引，咱们的开发电脑上没接调试器，板上能看到的现象咱们留了实验槽位，没跑过的咱们不编，不过 C 代码的编译咱们在电脑上真跑过了，反汇编是现贴的。至于不用调试器的另一条路，它的名字叫半主机，咱们放在[下一页半主机](./02-semihosting)里讲，最后的[printf 出路对比](./03-printf-routes-compared)会把几条路放到同一张表里比给您看。

## 数据走的路

一个字节从咱们的 C 代码出发，到电脑上的调试软件显示出来，中间要经 ITM、TPIU、调试器和电脑上的调试软件四个环节转发。整条路咱们画成了下面的图，后文每一段咱们都照着它讲：

```mermaid
flowchart LR
    C["咱们的 C 代码<br/>写 ITM 激励端口"] -->|"FIFO"| ITM["ITM<br/>0xE0000000 起的激励端口"]
    ITM -->|"ATB 跟踪总线"| TPIU["TPIU<br/>格式化加串行化"]
    TPIU -->|"TRACESWO 一根引脚"| SWV["调试器<br/>J-Link、ST-Link 等"]
    SWV -->|"USB"| PC["电脑上的调试软件<br/>SWV 数据窗口"]
```

咱们看到，ITM 和 TPIU 都挂在内核的调试区里，地址从 0xE0000000 起，两层都落在了芯片里面。出了芯片就只剩 TRACESWO 这根线了，它接到了调试器上，调试器再通过 USB 把数据交给电脑上的软件显示。

## ITM：32 个激励端口

ITM 是一个应用驱动的跟踪源，Cortex-M3 技术参考手册（ARM DDI 0337E）的 11.6 节给它的定位是支持 printf 风格的调试，用来跟踪操作系统和应用程序的事件<RefLink id="1" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 11.6 节：ITM 支持 printf 风格调试，以包的形式发出跟踪信息" />。它发出去的是一个个包，包的来源有三个，手册按高低顺序列了：软件直接写激励寄存器发出的包，DWT 产生的硬件包（DWT 就是咱们在停机、断点与观察点那一章的观察点页里见过的数据观察点单元），还有跟着包打出去的时间戳<RefLink id="2" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 11.6 节：软件、硬件、时间戳三种包来源及高低顺序" />。咱们这一页只关心软件这一路，因为 printf 风格的输出走的就是它。

软件能写的口子是 32 个激励端口（stimulus port），咱们查过手册，每个端口有自己的地址，范围从 0xE0000000 排到了 0xE000007C，一个端口占了 4 个字节，往哪个地址写数据，数据就从哪个端口发了出去<RefLink id="3" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), Table 11-19：Stimulus Ports 0-31，地址 0xE0000000-0xE000007C" />。习惯上 0 号端口留给 printf 这样的字节流，别的端口咱们可以拿去发变量值和事件标记，电脑那头的软件会按端口号分开显示。不过写进去也不是无条件就发的，每个端口在 Trace Enable 寄存器（地址 0xE0000E00）里有一个对应的使能位，位没打开的话，写进去的数据是不发的<RefLink id="4" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 11.6.1 节：写入激励端口时对应 Trace Enable 位已置位才进 FIFO" />。

数据落进的是 ITM 里的一个 FIFO。它满不满咱们能查，读任何一个激励端口的地址，返回值的最低位就是满标志，读到了 0 就是满，读到了 1 就是没满<RefLink id="5" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 11.6.1 节：读激励端口返回 FIFO 状态，bit[0] 0=满 1=不满" />。等缓冲的循环用的就是这个读法，咱们到反汇编逐行对的时候当场就能看到。

咱们动手写 ITM 之前，还有一道总闸是关着的。技术参考手册在寄存器一节的注意事项里写明了，调试异常与监视控制寄存器（DEMCR）里的 TRCENA 位要置上，然后才许咱们去配置和使用 ITM<RefLink id="6" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 11.6.1 节注意事项：TRCENA 使能之后才能配置 ITM" />。ITM 自己还设了一个总开关，就是 Trace Control 寄存器（地址 0xE0000E80）的最低位 ITMENA，手册写了它是主使能位，它没置上的时候，连激励端口和 Trace Enable 寄存器都不许咱们写<RefLink id="7" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), Table 11-22：bit[0] ITMENA 是主使能位" />。另外咱们还要留意一把锁，RM0008（ST 的 STM32F10xxx 参考手册）的表 229 记着，往 ITM 锁访问寄存器（地址 0xE0000FB0）写入了 0xC5ACCE55，其余寄存器的写权限才解得开<RefLink id="8" preview="RM0008 Rev 21, Table 229：向 E0000FB0 写 0xC5ACCE55 解锁 ITM 其余寄存器" />。

## 代码里发一个字节

CMSIS 在 core_cm3.h 里给了咱们现成的函数 ITM_SendChar，它走的是 0 号端口，咱们把源码引过来：

```c
__STATIC_INLINE uint32_t ITM_SendChar (uint32_t ch)
{
  if (((ITM->TCR & ITM_TCR_ITMENA_Msk) != 0UL) &&      /* ITM enabled */
      ((ITM->TER & 1UL               ) != 0UL)   )     /* ITM Port #0 enabled */
  {
    while (ITM->PORT[0U].u32 == 0UL)
    {
      __NOP();
    }
    ITM->PORT[0U].u8 = (uint8_t)ch;
  }
  return (ch);
}
```

函数头的注释值得咱们念一遍，注释的大意是，没有调试器连着并预订这个输出的时候，函数就直接返回了，有调试器但上一个字符还没发完的时候，函数就阻塞在那儿了<RefLink id="9" preview="CMSIS core_cm3.h, ITM_SendChar 函数注释：无调试器时直接返回，有调试器且未发完时阻塞" />。这样的行为跟串口打印不一样，咱们到限制那部分再展开。

笔者照着 CMSIS 的思路写了个最简版本，编译之后看了反汇编，确认编译器生成出来的访问地址跟手册对得上。源文件和命令都放在 `.dsh/rewrite/scratch/01-itm-and-swo/` 下面了，C 源码是这样的：

```c
#include <stdint.h>

#define ITM_TCR   (*(volatile uint32_t *)0xE0000E80)
#define ITM_TER   (*(volatile uint32_t *)0xE0000E00)
#define ITM_PORT0 (*(volatile uint32_t *)0xE0000000)

void itm_putc(uint8_t ch)
{
    if ((ITM_TCR & 1UL) == 0UL || (ITM_TER & 1UL) == 0UL)
        return;
    while (ITM_PORT0 == 0UL)
        ;
    *(volatile uint8_t *)0xE0000000 = ch;
}
```

编译命令和反汇编都是笔者在本机真跑的：

```bash
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c itm_demo.c -o itm_demo.o
```

```output
itm_demo.o:     file format elf32-littlearm


Disassembly of section .text:

00000000 <itm_putc>:
   0:	f04f 4260 	mov.w	r2, #3758096384	@ 0xe0000000
   4:	f8d2 3e80 	ldr.w	r3, [r2, #3712]	@ 0xe80
   8:	07d9      	lsls	r1, r3, #31
   a:	d507      	bpl.n	1c <itm_putc+0x1c>
   c:	f8d2 3e00 	ldr.w	r3, [r2, #3584]	@ 0xe00
   10:	07db      	lsls	r3, r3, #31
   12:	d503      	bpl.n	1c <itm_putc+0x1c>
   14:	6813      	ldr	r3, [r2, #0]
   16:	2b00      	cmp	r3, #0
   18:	d0fc      	beq.n	14 <itm_putc+0x14>
   1a:	7010      	strb	r0, [r2, #0]
   1c:	4770      	bx	lr
   1e:	bf00      	nop
```

咱们逐行对一下。偏移 0 的那一行把基址 0xE0000000 装进了 r2，偏移 4 的那一行读了 `0xE0000E80`（基址加 0xE80），检查的是 ITMENA，偏移 12 的那一行读了 `0xE0000E00`（基址加 0xE00），检查的是 0 号端口的使能位。偏移 14 到 18 的三行是等缓冲的循环，反复读 0 号端口的地址，直到最低位不再是 0 了，也就是不满了才出来。偏移 26 的 `strb`（汇编里的存储指令，按字节写内存）才是真正的发送，它往 `0xE0000000` 写了一个字节。笔者在本机上只能跑到编译这一步，这些地址落到开发板上之后 ITM 会不会照手册说的发包，咱们没有验证过，就不写现象了。

要是您想让 `printf` 也走这一路，那要在系统调用桩里把 write 挂到咱们的 ITM 上。桩长什么样，nano.specs 和 nosys.specs 各管什么，咱们在[系统调用桩与两个 specs 文件那一页](../../06-linking-and-runtime/03-c-runtime/02-syscalls-and-specs)逐行读过，改起来就是把桩里的发送语句换成 ITM_SendChar。

## SWO 引脚：数据出芯片靠 TPIU

ITM 的 FIFO 只是芯片里的暂存，数据的下一站在芯片外面，靠的是 TPIU。技术参考手册的 13.1 节给 TPIU 的定位是桥，它把 ITM 和 ETM 的跟踪数据合到一路数据流上（ETM 是嵌入式跟踪单元，靠指令流发跟踪的另一路，咱们这一页用不到它的数据），交给芯片外的跟踪端口分析器（TPA，就是接在调试器或者专业抓取设备上的采集端）<RefLink id="10" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 13.1 节：TPIU 是 ITM、ETM 到片外跟踪端口分析器之间的桥" />。TPIU 里还设了一个异步 FIFO，手册说它让跟踪数据发出去的速度不再依赖内核时钟的速度<RefLink id="11" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 13.1.2 节：异步 FIFO 让数据输出的速度不依赖内核时钟" />。

输出模式分成了同步和异步两种。咱们查到，同步模式要占用的引脚有好几个，RM0008 写明它只在更大的封装上才有，而异步模式只要一根引脚，走的就是 TRACESWO，因为这一路的成本低，手册给它的叫法是 low cost alternative<RefLink id="12" preview="RM0008 Rev 21, 31.17.7 节：异步模式只用 1 根引脚 TRACESWO，是低成本方案，带宽有限" />。咱们这块 F103C8T6 是 48 脚封装，能用的就是异步这一路了，走的引脚是 PB3。RM0008 的表 219 给它写的复用名是 JTDO/TRACESWO<RefLink id="13" preview="RM0008 Rev 21, 31.4.1 节 Table 219：JTDO/TRACESWO 复用引脚是 PB3" />，跟 JTAG 的数据输出脚是同一根。这里有一个绕不开的搭配问题，手册在图 362 后面写明了，异步跟踪咱们只能跟 SW-DP 搭着用（SW-DP 是串行线调试端口，咱们平时说的 SWD 走的就是这个端口），跟 JTAG-DP（JTAG 调试端口）是搭不了的<RefLink id="14" preview="RM0008 Rev 21, 31.3 节图 362 之后：TRACESWO 与 TDO 复用，异步跟踪只能配合 SW-DP 使用" />。所以咱们想看 SWO 输出，就得把咱们的调试器切到 SWD 模式，JTAG 模式下这根线是让 TDO 用着的。

PB3 平时也不是一直让给 SWO 的。RM0008 的表 233 说了，跟踪引脚默认是不分配的，要等调试器把调试 MCU 配置寄存器（DBGMCU_CR）里的 TRACE_IOEN 位和 TRACE_MODE 位写好了，这根线才被挂了上去<RefLink id="15" preview="RM0008 Rev 21, 31.17.2 节 Table 233：TRACE_IOEN=1 且 TRACE_MODE=00 时 PB3 分配给异步 TRACESWO，配置由调试器完成" />。异步模式对应的配置是 TRACE_IOEN 置 1、TRACE_MODE 写 00，这两下都是调试器软件干的活，咱们固件里的代码管不着。

TPIU 有几个要紧的寄存器，咱们挑要用的看。选协议的寄存器在 0xE00400F0，里面是两位的 PROTOCOL 字段，00 选的是同步跟踪端口，01 是串行线输出的 Manchester 编码（也是复位后的默认值），10 是串行线输出的 NRZ 编码，剩下的 11 保留<RefLink id="16" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), Table 13-6：PROTOCOL 字段 00=TracePort 01=Manchester 10=NRZ" />。Manchester 和 NRZ 的差别在时钟怎么恢复，RM0008 的 31.17.7 节说了，NRZ 这一路要按标准 UART 的办法采样，时钟频率要准到 5% 以内的精度，Manchester 就宽容一些了，10% 以内就够用了<RefLink id="17" preview="RM0008 Rev 21, 31.17.7 节：NRZ 需要时钟精度 5%，Manchester 容忍 10%" />。还有一个时序上的讲究，手册在选协议寄存器后面专门写了，跟踪数据正在发的时候改这个寄存器，发出去的数据就会坏<RefLink id="18" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), 13.2.2 节注意事项：输出过程中改协议寄存器会导致数据损坏" />。

::: warning
咱们发数据的中途不要去改 TPIU 的协议寄存器，技术参考手册是明说了的，这样做发出去的数据会损坏。调试器接管配置的时候，固件也最好别同时去碰 TPIU 的寄存器。
:::

## 三条限制：靠调试器、速度、缓冲

这一路的能力边界，咱们照着手册归纳成了三点，每一点都有手册的出处。

第一点是它离了调试器就什么都发不出去。TRCENA 是顶上的总闸，ITMENA 是 ITM 自己的开关，两个位通常都是调试器连上来的时候由调试器或者初始化代码置上的。咱们从 CMSIS 的源码也看到了，开关没开的时候 ITM_SendChar 一个字节都不写，直接就返回了。所以 SWO 输出在脱机跑的时候是没有的，这一点跟串口的用法完全不同，串口是不管调试器插不插都照发的。SWO 线上的事也依赖调试器，RM0008 写明了跟踪引脚的分配（DBGMCU_CR 的 TRACE_IOEN）由调试器主机来做，固件代劳不了<RefLink id="19" preview="RM0008 Rev 21, 31.17.2 节：TRACE 引脚的分配由调试器主机编程完成" />。

第二点说的是速度。TPIU 异步输出用的参考时钟叫 TRACECLKIN，RM0008 的 31.17.8 节写明了，在 STM32F10xxx 里这个时钟在芯片内部直接接的是 HCLK<RefLink id="20" preview="RM0008 Rev 21, 31.17.8 节：TRACECLKIN 内部连接 HCLK，异步跟踪只能在 CPU 频率稳定的时间段使用" />。TPIU 里有一个分频寄存器（地址 0xE0040010），里面是 13 位的 PRESCALER 字段，手册写了分频值是这个数加一<RefLink id="21" preview="Cortex-M3 TRM r1p1 (ARM DDI 0337E), Table 13-5：PRESCALER 字段 [12:0]，分频值为 Prescaler+1" />，所以调试器会按 HCLK 和目标波特率把分频数算好再写进去。TPIU 里的这层缓冲，正是咱们前面引过的那个异步 FIFO。因为正是它在替咱们攒数据，分频之后变慢的单引脚输出才没有把内核写入的节奏一起拖慢，咱们在手册里读到的“输出速度不依赖内核时钟”，指的就是这层缓冲起的作用。咱们手里只有一根引脚，要传的数据之外还得捎上编码需要的同步信息，手册对异步模式给的评语是带宽有限。时序上还有一处咱们要留意的讲究，因为参考时钟接的是 HCLK，手册提醒了异步跟踪只能在 CPU 频率稳定的时段用，复位前后内部 RC 振荡器的频率不一样，跟踪分析器不该在系统复位还没释放的时候就把跟踪打开，否则同步包的位时间和后面实际发的包对不上。

第三点说的是缓冲。固件能直接摸到的缓冲只有 ITM 里这个 FIFO，TPIU 里那个异步 FIFO 咱们碰不着（它归调试硬件管，状态也查不了），所以咱们写代码要操心的就是 ITM 这个。它满了之后的后果咱们分两头看。发送的这一头，FIFO 满的时候读激励端口返回的满标志是 0，ITM_SendChar 这样的阻塞式发送就停在了等待循环里，程序就被打印拖慢了，咱们打印得越多，程序就被它拖得越久了。数据的这一头，RM0008 的 31.14.2 节补了一句，溢出包是一种特殊的时间戳包，它告诉接收端有数据写进了 FIFO，而 FIFO 当时是满的<RefLink id="22" preview="RM0008 Rev 21, 31.14.2 节：溢出包是特殊的时间戳包，表示数据已写入但 FIFO 已满" />。至于满了之后那些数据到底发没发出去，手册的话到这里就停了，咱们不替它下断言。咱们在高频打印的场景里要记得这一点，必要时咱们就让程序自己查满了标志降速。

咱们把三点合起来看，这一路适合的是挂在调试器会话里看变量和事件。常驻的日志通道它当不了，因为脱了机它一个字节都发不出，咱们打印得越多，咱们的程序还会被满掉的 FIFO 拖得越久。至于几条出路怎么选，[对比那一页](./03-printf-routes-compared)里有完整的表。

## 实验槽位

真板上才能看到的 SWO 输出，咱们在这里留了槽位，等咱们接上调试器再补。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板接好了调试器，调试器切到了 SWD 模式）。
要观察什么：咱们让固件往 0 号激励端口发一行字符，同时在电脑上打开调试软件的 SWV 数据窗口，选中了 0 号端口。
预期现象：窗口里咱们应当能看到发的那一行字符，PB3 引脚上有 Manchester 或 NRZ 的波形，依据是手册里的几条，一条说了激励端口写入进 FIFO，一条说了 TPIU 从 TRACESWO 串行发出去。
手册依据：咱们引的是 Cortex-M3 技术参考手册（ARM DDI 0337E，r1p1 版）的 11.6 节与 13.1 节，还有 RM0008 的 31.17.2 节，外加它的 31.17.7 节。
记录：咱们还没有在开发板上跑过这一项，窗口的截图和波形都留着待填。
:::

<ReferenceCard>
  <ReferenceItem id="1" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="11.6 ITM" quotes="The ITM is an application driven trace source that supports printf style debugging" />
  <ReferenceItem id="2" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="11.6 ITM" />
  <ReferenceItem id="3" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="Table 11-19 ITM register summary" quotes="Stimulus Ports 0-31 地址 0xE0000000-0xE000007C" />
  <ReferenceItem id="4" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="11.6.1 ITM Stimulus Ports 0-31" />
  <ReferenceItem id="5" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="11.6.1 ITM Stimulus Ports 0-31" quotes="Reading from any of the stimulus ports returns the FIFO status in bit [0]: 0 = full, 1 = not full" />
  <ReferenceItem id="6" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="11.6.1 注意事项" />
  <ReferenceItem id="7" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="Table 11-22 ITM Trace Control Register" />
  <ReferenceItem id="8" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.14, Table 229 Main ITM registers" quotes="Write 0xC5ACCE55 to unlock Write Access to the other ITM registers" />
  <ReferenceItem id="9" author="Arm Ltd. 与社区贡献者" title="CMSIS, core_cm3.h" publisher="Arm" chapter="ITM Functions" quotes="ITM_SendChar：无调试器预订输出时直接返回，有调试器但上一字符未发完时阻塞" />
  <ReferenceItem id="10" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="13.1 About the TPIU" quotes="The TPIU acts as a bridge between the on-chip trace data ... and an off-chip Trace Port Analyzer" />
  <ReferenceItem id="11" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="13.1.2 TPIU components" />
  <ReferenceItem id="12" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.17.7 Asynchronous mode" quotes="This is a low cost alternative to output the trace using only 1 pin: this is the asynchronous output pin TRACESWO" />
  <ReferenceItem id="13" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.4.1, Table 219 SWJ debug port pins" quotes="JTDO/TRACESWO 引脚分配是 PB3" />
  <ReferenceItem id="14" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.3, Figure 362 SWJ debug port" quotes="the asynchronous TRACE output (TRACESWO) is multiplexed with TDO ... the asynchronous trace can only be used with SW-DP, not JTAG-DP" />
  <ReferenceItem id="15" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.17.2, Table 233 Flexible TRACE pin assignment" quotes="TRACE_IOEN=1 且 TRACE_MODE=00 时 PB3 分配给异步 TRACESWO，配置由调试器主机编程" />
  <ReferenceItem id="16" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="Table 13-6 Selected Pin Protocol Register" quotes="00 TracePort mode || 01 SerialWire Output (Manchester)，复位默认值 || 10 SerialWire Output (NRZ)" />
  <ReferenceItem id="17" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.17.7 Asynchronous mode" />
  <ReferenceItem id="18" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="13.2.2 Selected Pin Protocol Register 注意事项" quotes="If this register is changed while trace data is being output, data corruption occurs" />
  <ReferenceItem id="19" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.17.2 TPUI TRACE pin assignment" />
  <ReferenceItem id="20" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.17.8 TRACECLKIN connection inside the STM32F10xxx" quotes="this TRACECLKIN input is internally connected to HCLK || the application is restricted to use to time frames where the CPU frequency is stable" />
  <ReferenceItem id="21" author="Arm Limited" title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E" publisher="Arm" year="2006" chapter="Table 13-5 Async Clock Prescaler Register" quotes="PRESCALER [12:0]: Divisor for TRACECLKIN is Prescaler + 1" />
  <ReferenceItem id="22" author="STMicroelectronics" title="RM0008: STM32F10xxx reference manual" publisher="ST" year="2021" chapter="31.14.2 Time stamp packets, synchronization and overflow packets" quotes="An overflow packet consists is a special timestamp packets which indicates that data has been written but the FIFO was full" />
</ReferenceCard>
