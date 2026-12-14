---
title: J-Link RTT 调试指南：原理、通道配置与性能取舍
description: 在真正的开发板上打日志、收命令：RTT 的工作原理、上行下行通道的配置、三种写入模式与性能取舍。
chapter: 1
tags:
  - toolchain
difficulty: beginner
---

# J-Link RTT 调试指南：原理、通道配置与性能取舍

上一页咱们把模拟器 [micro-forge](./micro-forge)（这门课的主力模拟器，跑固件、拍快照、追总线访问都用它）用熟了，可它的本事只到模拟世界为止。固件总有一天要跑到您手里那块 Blue Pill 上，等它真的跑起来，内核里发生了什么，咱们从外面一点也看不见，能走的只剩把消息送出来的一条路。老路是咱们都走过的 UART 串口，它每发一个字符都得逐位地挪出去，日志一旦多了起来，咱们任务和中断的节拍就被拖慢了。这一页咱们讲另一条路，SEGGER 的 RTT，您把它学会，就能在真正的开发板上实时看日志、收命令，还不用占 UART 的引脚。

RTT 的全名是 Real Time Transfer（实时传输），它是 SEGGER 提出的一种调试数据通道。思路咱们一句话就能交代清楚：目标程序把日志写进 RAM 里的一块环形缓冲区，然后咱们的调试器在后台把这块内存读走。传输的瓶颈从串口的逐位移送，换成了内存写入加调试器读取，所以它对咱们时序的影响通常远小于 UART 的 `printf`。不过“实时”两个字是有边界的，笔者得替它说清楚：格式化、内存拷贝、锁和缓冲区管理都有少量开销，缓冲区写满的时候还可能给您丢数据或者阻塞写入。这几笔开销怎么掂量，本页末尾的性能与取舍一节咱们摆在一起对比。

## 动手前要备齐的东西

笔者把清单列在这里，您逐项核对：

- 一块支持 SWD 或 JTAG 的开发板。SWD 是只占两根信号线的调试接口，Blue Pill 板把这两根线引了出来，对应的引脚是 PA13 和 PA14，咱们这门课从头到尾用的就是它。JTAG 是另一种调试接口，占的信号线比 SWD 多，本页讲的读法对它同样适用，只是咱们手里这块板子走的是 SWD。
- 一个 J-Link 调试探针（探针就是插在电脑和开发板中间、替咱们执行调试动作的小盒子），USB 连接要稳。您用其他品牌的探针也行，但您得确认它支持 RTT 或者后台内存访问。
- 电脑上装好 [J-Link 驱动和工具包](https://www.segger.com/downloads/jlink/)，里面有 RTT Viewer，也有 J-Link 的命令行工具。
- 目标工程里放进 SEGGER 官方 [RTT 仓库](https://github.com/SEGGERMicro/RTT.git)的 `SEGGER_RTT.c`、`SEGGER_RTT.h`，您需要格式化输出时再加 `SEGGER_RTT_printf.c`。
- 可选的 OpenOCD 或其他调试服务器。不同版本对 RTT 的发现和读取方式有差别，所以本页讲的函数签名和细节，咱们都以 SEGGER 官方那份 RTT 源码为准。

有一条前提笔者要摆在明面上：RTT 不会凭空建立链路。调试器必须连得上您的芯片、读得动目标 RAM，还要能在程序运行的时候找到那块控制块（控制块是 RTT 在目标 RAM 里留的一小块登记表，记着每个通道缓冲区的位置和读写进度），缺一条咱们就通不了。

## RTT 靠什么传数据

### 目标板和调试器各做什么

RTT 的通信是异步的，目标程序不用等咱们的调试器来收数据，调试器也不用打扰目标程序的运行，两边各干各的。咱们顺着一次完整的 `printf` 走一遍，您一眼就能看清四个环节各归谁管：

1. 目标板这一头，应用调用 `SEGGER_RTT_printf(0, "Hello RTT!\n")`。这个函数碰都不碰 UART，它把字符串写进 RAM 里上行通道 0 的环形缓冲区，挪了一下写指针就返回了。
2. 电脑那一头，RTT Viewer 通过 J-Link 周期性地去读目标 RAM 里的 RTT 控制块。它发现上行通道 0 的读指针和写指针不相等，就知道有新数据到了。
3. J-Link 顺着 SWD 或 JTAG 把新增的字节读出来，然后主机软件再把它们显示在咱们屏幕上。
4. 反方向也走得通：您在 RTT Viewer 里敲的字符被写进下行缓冲区，目标程序用 `SEGGER_RTT_GetKey()` 或 `SEGGER_RTT_Read()` 把它们取出来。

![RTT 控制块与环形缓冲区：固件写上行缓冲区，J-Link 读走；PC 写下行缓冲区，固件取走](./images/rtt-control-block-ring-buffer.png)

调试器为什么能在芯片跑着的时候读它的 RAM？咱们找得到凭据，就在 Arm 的调试架构里。Cortex-M3 的调试端口后面挂着一个内存访问端口（MEM-AP，Arm 在文档里给它起的名字是 Memory Access Port），调试器借着它就能访问片上总线上的内存，目标程序全程都感觉不到咱们在动它的内存<RefLink id="1" preview="Arm ADIv5, IHI0031, Chapter C2: The Memory Access Port" />。整条链路绕开了 UART 外设，也没有中断服务程序搬数据的负担，所以咱们付出的开销通常很小。占 RAM 的代价它躲不开：缓冲区多大，咱们在编译前就用宏定好了，默认的上行缓冲区是 1024 字节。您的芯片要真只剩几 KB RAM，这一点您就得掂量着设。

### 控制块里有什么

RTT 控制块住在咱们这块目标 RAM 里，它给咱们保存每个缓冲区的地址、大小、读写位置和 Flags（标志位，咱们后文细讲）。J-Link 靠扫描一块已知的 ID 字符串在 RAM 里定位控制块，然后按读写指针替咱们判断数据是空是满。

判断的规则咱们记两条。读指针追平了写指针，咱们就知道缓冲区是空的。实现通常留出了一个字节出来，留出的这个字节专门替咱们区分空和满，所以咱们标称 N 字节的缓冲区，咱们最多只能装进 N 减 1 字节。

## 上行、下行与通道

### 两个方向，各自编号

咱们现在看 RTT 的两个方向。上行缓冲区（Up Buffer）里的数据由固件写入、主机读取，方向是从 MCU 流到咱们的 PC，咱们常用的接口是 `SEGGER_RTT_Write()`、`SEGGER_RTT_WriteString()` 和 `SEGGER_RTT_printf()`。下行缓冲区（Down Buffer）里的数据由主机写入、固件读取，方向是从 PC 流进咱们的 MCU，咱们常用的接口是 `SEGGER_RTT_Read()` 和 `SEGGER_RTT_GetKey()`。

比如咱们在 STM32 上执行这一句，这就是咱们发出的上行数据：

```c
SEGGER_RTT_printf(0, "Hello STM32!\n");
```

然后您在 RTT Viewer 里输入 `LED_ON`，STM32 就用 `SEGGER_RTT_Read()` 把它取了出来，这就是您送下去的下行数据。

通道索引（`BufferIndex`）是从 0 开始数的，上行和下行各有自己的一套索引。咱们写 `SEGGER_RTT_Write(0, ...)`，写的是上行通道 0，咱们调 `SEGGER_RTT_Read(0, ...)`，读的是下行通道 0。两个 0 的编号相同，可它们对应的是两块不同的缓冲区，这个对应关系您别弄混。

### 虚拟终端是另一回事

`TerminalId` 指的是虚拟终端编号。多个虚拟终端共享的是上行通道 0，靠数据流里的控制命令切换显示位置，所以咱们看到的 RTT Viewer 虚拟终端功能，就是针对上行通道 0 做的<RefLink id="2" preview="SEGGER Knowledge Base: J-Link RTT Viewer" />。

::: warning
`SEGGER_RTT_SetTerminal(1)` 是咱们选虚拟终端 1，`SEGGER_RTT_Write(1, ...)` 是咱们写上行通道 1，这两件事您别混了。上行通道 1、2 是真正独立的通道，配好了它们也不会自动在 RTT Viewer 里给您多出窗口，得要主机工具支持选择并读取对应的通道才行。官方的工具通常只用通道 0。
:::

### 额外通道怎么配

默认的实现每个方向只建立通道 0，通常拿来走可打印的终端输入输出。其他通道咱们按用途拆分数据：上行 0 帮咱们走日志、错误信息和调试输出，额外的上行通道走您要采集的分析数据、事件追踪这类二进制内容，免得它们和文本混在咱们同一个字节流里，下行 0 帮您收命令和参数，额外的下行通道走配置或独立的控制数据流。

通道槽位的数量由 `SEGGER_RTT_MAX_NUM_UP_BUFFERS` 和 `SEGGER_RTT_MAX_NUM_DOWN_BUFFERS` 决定，但有槽位不等于咱们已经配置好了。通道 0 的名称、缓冲区地址、大小和默认 Flags 在编译配置里确定，咱们调用 `SEGGER_RTT_Init()` 或者任何会触发内部初始化的写入函数之后，它们就立即生效了。咱们对通道 0 调用 `SEGGER_RTT_ConfigUpBuffer()` 或 `SEGGER_RTT_ConfigDownBuffer()` 时，只有 Flags 能由您手动改，传入的名称、地址和大小不会替换编译时的默认值。

通道 1 及以上就得由咱们自己的应用在初始化阶段分别调用 `SEGGER_RTT_ConfigUpBuffer()` 或 `SEGGER_RTT_ConfigDownBuffer()`，提供长期有效的名称和环形缓冲区。配置函数本身是不收发数据的，所以之后咱们要用对应索引的 `Write()` 和 `Read()` 来收发。

### 当前工程的默认配置

配置的读取顺序是 `SEGGER_RTT.h`、`SEGGER_RTT_ConfDefaults.h`、`SEGGER_RTT_Conf.h`。等您按前面的清单把 RTT 源码放进工程，`SEGGER/Config/SEGGER_RTT_Conf.h` 没有覆盖任何配置的话，下面这些默认值对咱们直接生效，编译命令里的宏定义仍可能再覆盖它们：

| 配置宏 | 默认值 | 含义 |
| --- | --- | --- |
| `SEGGER_RTT_MAX_NUM_UP_BUFFERS` | `3` | 最多 3 个上行通道槽位，索引 0、1、2 |
| `SEGGER_RTT_MAX_NUM_DOWN_BUFFERS` | `3` | 最多 3 个下行通道槽位，索引 0、1、2 |
| `BUFFER_SIZE_UP` | `1024` | 默认上行通道 0 的内存大小（字节） |
| `BUFFER_SIZE_DOWN` | `16` | 默认下行通道 0 的内存大小（字节） |
| `SEGGER_RTT_MODE_DEFAULT` | `SEGGER_RTT_MODE_NO_BLOCK_SKIP` | 通道 0 的默认模式 |
| `SEGGER_RTT_PRINTF_BUFFER_SIZE` | `64u` | 格式化输出的临时缓冲区大小 |

`SEGGER_RTT_ConfDefaults.h` 里和默认缓冲区大小相关的定义，咱们原样搬出来看：

```c
#ifndef BUFFER_SIZE_UP
#define BUFFER_SIZE_UP   (1024)
#endif

#ifndef BUFFER_SIZE_DOWN
#define BUFFER_SIZE_DOWN (16)
#endif
```

咱们要调整大小，就在自己工程的 `SEGGER_RTT_Conf.h` 里覆盖这些宏，默认配置文件您别直接改。上面那个表里给咱们写了 3 个槽位，可这不代表 3 个通道都已经配好了，初始化时只建立了上行 0 和下行 0，索引 1 和 2 咱们要另外配置。

## 三种写入模式（Flags）

Flags 决定的是一件事：写入方发现缓冲区空间不足时，它替您怎么办。

| 完整宏名称 | 值 | 空间不足时的行为 |
| --- | --- | --- |
| `SEGGER_RTT_MODE_NO_BLOCK_SKIP` | `0` | 非阻塞，装不下本次完整写入时，本次不写 |
| `SEGGER_RTT_MODE_NO_BLOCK_TRIM` | `1` | 非阻塞，写入能容纳的部分，剩余舍弃 |
| `SEGGER_RTT_MODE_BLOCK_IF_FIFO_FULL` | `2` | 阻塞，等主机取走数据腾出空间，直到写完 |

咱们拿一个具体例子算一遍。您写 20 字节但缓冲区只剩 8 字节空间，那 SKIP 替您写入 0 字节，TRIM 替您写入 8 字节，BLOCK 等待之后把您的 20 字节写满。下行缓冲区的情况不太一样，PC 通常是写入它的那一方，具体行为看主机端的实现，所以咱们把它配成 BLOCK，并不会让 MCU 这头的 `SEGGER_RTT_Read()` 替咱们自动等待。

::: warning
默认的 SKIP 模式在缓冲区满的时候会整条丢日志。您要是发现板子跑久了日志“断流”，那就该查缓冲区是不是被塞满了。
:::

## 给日志上颜色

咱们看 RTT 头文件里那组 `RTT_CTRL_TEXT_*` 宏，它们其实只是主机终端认得的 ANSI/VT100 控制序列。宏里的 `\x1B` 由编译器给您换成 ESC 字符（十六进制 `0x1B`），后面的 `[2;30m` 这类参数请终端换前景色，其中 `2` 表示较暗的样式，`30` 到 `37` 依次给您排开是黑、红、绿、黄、蓝、品红、青、白：

```c
#define RTT_CTRL_TEXT_BLACK   "\x1B[2;30m"
#define RTT_CTRL_TEXT_RED     "\x1B[2;31m"
#define RTT_CTRL_TEXT_GREEN   "\x1B[2;32m"
#define RTT_CTRL_TEXT_YELLOW  "\x1B[2;33m"
#define RTT_CTRL_TEXT_BLUE    "\x1B[2;34m"
#define RTT_CTRL_TEXT_MAGENTA "\x1B[2;35m"
#define RTT_CTRL_TEXT_CYAN    "\x1B[2;36m"
#define RTT_CTRL_TEXT_WHITE   "\x1B[2;37m"
#define RTT_CTRL_RESET        "\x1B[0m"
```

用法是咱们把颜色宏放在文本前面，文本后面咱们再发一个 `RTT_CTRL_RESET` 恢复默认。C 语言会替咱们自动拼接相邻的字符串字面量，所以 `WriteString()` 和 `printf()` 咱们都能用：

```c
SEGGER_RTT_WriteString(0,
    RTT_CTRL_TEXT_RED "ERROR: motor timeout" RTT_CTRL_RESET "\n");

SEGGER_RTT_printf(0,
    RTT_CTRL_TEXT_GREEN "speed=%d" RTT_CTRL_RESET "\n", speed);
```

颜色控制字节会占咱们上行缓冲区的空间，但您日志的正文长度它不改变。颜色只在主机端解释了控制序列时才生效，咱们要是拿原始数据采集工具去看，就可能直接看到这些转义的字节。颜色作用于当前活动的虚拟终端，切换终端后咱们要在需要的位置重新发送，日志结束咱们记得恢复样式。`RTT_CTRL_RESET` 若工程头文件已经给您提供了，咱们直接复用就好，别把它重复定义了。

## 性能与取舍

### 它到底有多快

RTT 的一次短文本输出通常只需要格式化加一次内存写入，目标端的耗时可接近 `memcpy()` 的量级。不过咱们实际跑起来的表现，取决于 J-Link 的型号、调试接口速度、主机轮询频率、缓冲区大小和写入模式，这几项里任何一项掉了，咱们看到的速度都跟着掉。

![RTT 输出延迟示例：短文本写入在目标端的开销接近一次内存拷贝](./images/rtt-output-latency.png)

传输速度的上限由两头共同决定：目标缓冲区能不能持续吸收咱们的数据，以及 J-Link 和调试接口的读取速度。在官方的示例里，即使咱们的目标缓冲区只有 512 字节，咱们把接口速度调高也能到约 2 MB/s，普通型号的典型速度会低一些。宣传里的峰值咱们别当成自己的板子一定能跑到的数，拿您的板子和日志负载实测才算数。

![RTT 传输速度示例：吞吐量随接口速度提高，受缓冲区大小牵制](./images/rtt-transfer-speed.png)

### 缓冲区设多大

咱们把缓冲区至少设到装得下一次突发写入。日志要是在 1 ms 里持续地产生，那咱们还得覆盖这段时间的峰值数据量。咱们设得越大，J-Link 一时没来得及读走咱们的数据，咱们也不容易丢日志，代价是多吃您的 RAM。

![RTT 缓冲区大小示例：突发写入量决定缓冲区下限](./images/rtt-buffer-size.png)

内存占用咱们好算：RTT 实现本身只占少量 ROM，控制块和每个通道的描述符占一点 RAM，真正吃空间的是各通道的环形缓冲区。常见的起点是上行 1 KB、下行 16 到 32 字节，咱们再按日志峰值和丢失情况调整。

![RTT 内存占用示例：环形缓冲区是 RAM 占用的大头](./images/rtt-memory-usage.png)

### 模式怎么选

笔者把选择条件直接给您：时序要紧的中断和实时任务里，咱们用默认的 SKIP，丢一条日志好过卡住咱们的任务。日志一条都不能截断的场合您用 BLOCK，但您得确认等待不会拖垮实时性。TRIM 是折中的选择，您宁可截断也不等。多任务同时往 RTT 写的时候，咱们要在应用层把整条日志串行化，不然不同任务的文本会交错着混在一起。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上 J-Link，用咱们的 RTT Viewer 看输出）。
要观察什么：咱们在主循环里持续打印计数，然后故意把 `BUFFER_SIZE_UP` 调小了，对比 SKIP、TRIM、BLOCK 三种模式下的输出。
预期现象：咱们应当看到 SKIP 整条丢日志，TRIM 截断了日志，BLOCK 让咱们的循环变慢，理由是前文三种模式的定义。
手册依据：SEGGER 官方的 RTT 源码里，`SEGGER_RTT.h` 定义了模式宏，`SEGGER_RTT_ConfDefaults.h` 里写着默认的值。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Arm Debug Interface Architecture Specification ADIv5.0, ARM IHI 0031"
    publisher="Arm"
    chapter="Chapter C2: The Memory Access Port"
  />
  <ReferenceItem
    id="2"
    author="SEGGER Microcontroller"
    title="J-Link RTT Viewer (SEGGER Knowledge Base)"
    url="https://kb.segger.com/J-Link_RTT_Viewer"
  />
</ReferenceCard>
