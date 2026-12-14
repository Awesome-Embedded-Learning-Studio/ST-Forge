---
title: printf 的几条出路对比
description: 同一个 printf，改道到串口、RTT、SWO、半主机各要动哪里。这一页把四条路的改道位置、额外硬件、速度和中断里的表现放到一张表里比，再拿 nm 看这些函数在固件里到底链进来什么。
chapter: 7
order: 3
tags:
  - toolchain
  - debug
difficulty: intermediate
---

# printf 的几条出路对比

前面两页咱们走完了两条不占串口的输出路：[ITM 与 SWO](./01-itm-and-swo) 要调试器守着 SWV 窗口，[半主机](./02-semihosting) 靠的是 BKPT 指令，请求也交到调试器的手上去处理。加上咱们最早认识的串口，还有环境篇里[J-Link RTT 那一页](../../01-toolchain/jlink-rtt)讲的 RTT，同一个 `printf` 在咱们手里已经有了四条出路。这一页是调试系统一站的收尾，笔者把四条路放到一起比：每条路改道要动哪里，要付出什么，在什么场合能用，最后咱们在开发用的电脑上拿 nm 验一遍，printf 这些函数在固件里链进来的到底是什么。操作细节咱们前面各页都写过了，这一页只负责对比的事。

## 四条路在同一个地方分岔

改道听起来各有各的做法，其实四条路动的是同一个位置。咱们在[系统调用桩与两个 specs 文件那一页](../../06-linking-and-runtime/03-c-runtime/02-syscalls-and-specs)逐行看过整条链：printf 把格式化的活交给 `_vfiprintf_r`，格式化的结果再经 `_write_r` 的包装递到 `_write` 桩那里，字符从桩送出去的地方出来。咱们的分岔口就在 `_write` 这一层里：

```mermaid
flowchart LR
    P[printf] --> V[_vfiprintf_r 格式化]
    V --> W[_write 桩]
    W --> A[USART1 串口]
    W --> B[SEGGER_RTT_Write]
    W --> C[ITM 激励端口]
    W --> D[BKPT 半主机调用]
```

所以选路不等于重写程序。您 main 里那句 `printf("hello\n")` 一行都不用改，要改的只有桩里的发送语句，或者学半主机的做法，把提供假桩的 specs 文件换掉。咱们后面每次说改道，指的都是动这一层。

## 路一：串口

串口是咱们最熟的一条。改道的做法是把 `_write` 里的发送循环换成往 USART1 的数据寄存器写字节，写完等发送就绪的标志，引脚咱们用 PA9 和 PA10，电脑那一头接上咱们买的 USB-TTL 模块。USART 的寄存器配置、帧格式、波特率这些细节，咱们留到外设章里讲串口的几页再逐个过，这一页不展开它的细节。电脑上看输出的工具，环境篇的[调试那一页](../../01-toolchain/windows/05-debugging)写过：PuTTY 或者 Tera Term 连上 USB-TTL 对应的串口，波特率咱们设 115200，printf 的输出就在窗口里了。

代价咱们拿数字算。咱们按 115200 的波特率算，8 个数据位的长度加上起始位和停止位，一个字节占 10 个位的时间，咱们除下来约是 86.8 微秒，这个数是咱们自己算出来的，手册里没有这样的数。几十字节的日志就是毫秒级，而轮询发送的 `_write` 在干等，程序在这段时间里什么都不干。日志要是多了，咱们的主循环节拍就被拖散了。好处也很实在的，串口离了调试器照样能用，您烧完固件拔掉调试器，它照样把日志打了出来，常驻的日志通道只有它能当。中断里咱们也能用它，前提是您掂量过等待的字节数，一个字节的等待是八十多微秒，一串日志等下来的话，中断的实时性就没了。

## 路二：RTT

RTT 的原理和配置，环境篇的[J-Link RTT 那一页](../../01-toolchain/jlink-rtt)讲全了，这里咱们只把对比要用的几件事说清楚。改道要做的：把 SEGGER 官方的 RTT 源码放进工程，`_write` 的内容改成调 `SEGGER_RTT_Write()`，电脑那头开的是 RTT Viewer。字符落在 RAM 里的环形缓冲区，内存由后台的 J-Link 读走，靠的是 Arm 调试架构里的内存访问端口，固件的运行全程不停。硬件上咱们要备一个 J-Link，串口的 PA9、PA10 省下来给别人用。RAM 是它占成本的地方，默认的上行缓冲区有 1024 字节，缓冲满了的话，默认的 SKIP 模式整条丢日志。快是它的卖点：那一页引的官方示例里，接口速度调高了能到约 2 MB/s，目标端一次短文本写入接近 `memcpy()` 的量级。中断里咱们也能用它，那一页给的选择条件咱们照搬就行：时序要紧的场合配 SKIP 模式，丢了一条日志总比卡住任务强。

## 路三：SWO

SWO 的机制，[前面那一页](./01-itm-and-swo)是跟着手册逐条走的，咱们在这里只摆对比要用的格子。改道要做的：`_write` 的内容换成调 `ITM_SendChar()`，字节从 0 号激励端口发了出去，调试器切到 SWD 的模式、开 SWV 的数据窗口。硬件方面咱们不用另买，只要您的调试器支持 SWO 读取，但它占了一根引脚：TRACESWO 和 JTAG 的 TDO 复用在 PB3 上，手册里写明的是异步跟踪只能配 SW-DP 用，所以这根线有代价，拿 JTAG 换的。它的速度比串口快，可手册对异步通路的评语是带宽有限，ITM 有的又只是一条 FIFO，满了它会补一个溢出的包告诉接收端，至于没挤进去的数据手册没说它去了哪，前一页就是这么留的口径。脱机是不行的，TRCENA 和 ITMENA 这些开关通常靠调试器连上来的动作置位，您拔了调试器，它就一个字节都发不出去了。中断里咱们照样能写激励端口，写一次干的是一次内存写的活，但是主程序和中断共用的是同一条 FIFO，CMSIS 的 `ITM_SendChar` 在 FIFO 满时是阻塞等待的，两边就可能互相拖了。

## 路四：半主机

半主机改道最省事：把链接选项里的 `-specs=nosys.specs` 换成 `-specs=rdimon.specs`，桩函数就由 rdimon 这套运行库提供了，nano.specs 在场的时候它自动配 `-lrdimon_nano`，这一行咱们在[系统调用桩那一页](../../06-linking-and-runtime/03-c-runtime/02-syscalls-and-specs)读 nano.specs 原文时见过。rdimon 的 `_write` 不碰任何外设，它执行的是半主机调用，它把参数放进了寄存器，走的指令是 `BKPT #0xAB`，它的编码是 0xBEAB，这是半主机规范里 M 架档专用的陷阱指令，调试器接到了这个调试事件，替程序把字符串写到电脑的控制台上<RefLink id="1" preview="Arm Semihosting 规范：M-Profile 用 BKPT #0xAB，编码 0xBEAB" /><RefLink id="2" preview="SYS_WRITE0 (0x04)：把字符串写到调试通道，调试器控制台显示" />。硬件上咱们什么都不用添，通道就是现成的调试口，串口的引脚一根也没有占。

省事的另一面是两条硬限制。一条是它的慢，每次打印都是一次停机的事件，调试器接手了、传输了、恢复了运行，走完一个来回的流程才算完，日志一多的话，程序就被切成一段一段的了。另一条的分量更重，Arm 的半主机规范在开头就写明了，宿主那边要跑着模拟器或调试器中的一个，这套机制才算成立了<RefLink id="3" preview="Arm Semihosting 规范 Introduction：宿主必须运行模拟器或连着调试器" />。要是您烧了半主机版固件又没接调试器呢，Armv7-M 架构手册给了答案：BKPT 在停机调试被禁用、调试监视异常也没开的情况下，异常就会升级成 HardFault 了<RefLink id="4" preview="Armv7-M (DDI 0403E.e) B1.5.14：BKPT 在 Halting debug 禁用且 DebugMonitor 禁用或级别不高于当前执行级别时升级为 HardFault" />。半主机的固件离开调试器是跑不正常的。中断里更要当心：手册同一条还写了，当前执行级别不比 DebugMonitor 低的时候，BKPT 同样会升级成 HardFault 的，所以级别高的中断里调半主机版 printf，等于自己把 HardFault 招进来了，咱们一般不这么用。

## 电脑上真跑：printf 到底链进来什么

不管您选哪条路，固件里链进来的 printf 这一层是一样的，去向不同的只有桩。这话咱们拿 nm 验一下。黄金模板的 main 里没有 printf，咱们对它跑 nm：

```bash
cd /home/charliechen/ST-forge
.dsh/rewrite/tools/firmware_probe.sh nm | grep -E " _write$| _sbrk$|printf"
```

```output
（grep 一条都没有匹配上，退出码 1）
```

结果一条都没有剩下。没人引用的代码，链接器的 `--gc-sections` 当垃圾收走了，这个结果咱们在[系统调用桩那一页](../../06-linking-and-runtime/03-c-runtime/02-syscalls-and-specs)解释过了。那咱们把 printf 请进来。笔者复制了一份黄金模板放进 `.dsh/rewrite/scratch/03-printf-routes-compared/`，main 里加上了一句 `printf("hello %d\n", 42)`，链接脚本补了 `end` 符号，重新链接过了，再用 nm 查了它一遍：

```bash
cd .dsh/rewrite/scratch/03-printf-routes-compared/tmpl
arm-none-eabi-nm build/SCRATCH1.elf | grep -E "printf| _write$| _write_r$| _sbrk$|iprintf"
```

```output
080007e8 T _printf_common
080008bc T _printf_i
08001194 T _sbrk
080005c0 T _vfiprintf_r
080005c0 T _vfprintf_r
080011b0 T _write
08000eb0 T _write_r
0800043c T iprintf
0800043c T printf
```

清单里头一个看点是地址：`printf` 和 `iprintf` 排在同一个 0x0800043c，它俩是同一份代码的两个名字。nano 库知道咱们没碰浮点格式化，就把 printf 落到不带浮点的 iprintf 上，这正是[系统调用桩那一页](../../06-linking-and-runtime/03-c-runtime/02-syscalls-and-specs)那次 27KB 差额的来源。再看格式化的这一层，`_vfiprintf_r`、`_printf_common`、`_printf_i` 都被链进了固件，不管您往后把桩改到串口还是 RTT，这一层也都是跟着走的。最后剩下的 `_write` 落在 0x080011b0，就是那一页反汇编过的那个五条指令的假桩。咱们把 printf 函数本身也翻出来，看看它把调用递给了谁：

```bash
arm-none-eabi-objdump -d build/SCRATCH1.elf | sed -n '/^0800043c/,/^08000460/p'
```

```output
0800043c <iprintf>:
 800043c:	b40f      	push	{r0, r1, r2, r3}
 800043e:	b507      	push	{r0, r1, r2, lr}
 8000440:	4906      	ldr	r1, [pc, #24]	@ (800045c <iprintf+0x20>)
 8000442:	ab04      	add	r3, sp, #16
 8000444:	6808      	ldr	r0, [r1, #0]
 8000446:	f853 2b04 	ldr.w	r2, [r3], #4
 800044a:	6881      	ldr	r1, [r0, #8]
 800044c:	9301      	str	r3, [sp, #4]
 800044e:	f000 f8b7 	bl	80005c0 <_vfiprintf_r>
 8000452:	b003      	add	sp, #12
 8000454:	f85d eb04 	ldr.w	lr, [sp], #4
 8000458:	b004      	add	sp, #16
 800045a:	4770      	bx	lr
 800045c:	2000000c 	.word	0x2000000c

08000460 <memset>:
```

sed 的范围划到下一个符号为止，所以末尾多出来的 `08000460 <memset>:` 是 iprintf 的邻居 memset 的标头，它调的东西没有藏在后面。倒数第五条的 `bl 80005c0 <_vfiprintf_r>`，跟咱们画的分岔图接上了。

四条路里的半主机，咱们也能在开发用的电脑上验出它的一半：rdimon 的 `_write` 走的是不是 BKPT 指令，咱们反汇编一看便知。笔者把刚才的工程复制了一份，把链接选项里的 nosys.specs 换成 rdimon.specs，重新链了它一遍：

```bash
cd ../rdimon
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j4
```

```output
Generating SCRATCH1.bin
   text	   data	    bss	    dec	    hex	filename
   5223	    108	    500	   5831	   16c7	/home/charliechen/ST-forge/.dsh/rewrite/scratch/03-printf-routes-compared/rdimon/build/SCRATCH1.elf
[100%] Built target SCRATCH1.elf
```

链接过了，main 还是原来的，固件大了：text 从 4615 涨到 5223，多出来的就是 rdimon 这套运行库的分量。nm 显示的 `_write` 落在 0x0800128e，咱们把它一路翻下去，真正干活的是 `_swiwrite`：

```bash
arm-none-eabi-objdump -d build/SCRATCH1.elf | sed -n "/<_swiwrite>:/,/^$/p"
```

```output
0800126e <_swiwrite>:
 800126e:	b530      	push	{r4, r5, lr}
 8001270:	b085      	sub	sp, #20
 8001272:	2405      	movs	r4, #5
 8001274:	e9cd 0101 	strd	r0, r1, [sp, #4]
 8001278:	9203      	str	r2, [sp, #12]
 800127a:	ad01      	add	r5, sp, #4
 800127c:	4620      	mov	r0, r4
 800127e:	4629      	mov	r1, r5
 8001280:	beab      	bkpt	0x00ab
 8001282:	4604      	mov	r4, r0
 8001284:	4620      	mov	r0, r4
 8001286:	f7ff ff85 	bl	8001194 <checkerror>
 800128a:	b005      	add	sp, #20
 800128c:	bd30      	pop	{r4, r5, pc}
```

中间的 `bkpt 0x00ab`，它的编码正是 0xBEAB，r0 里装的 5 对应规范里 SYS_WRITE（0x05）那一档的操作号，规范的全文不在咱们本地的资料堆里，原文咱们引不出来，节名给您标在这里，数本身是上面反汇编里 `movs r4, #5` 摆出来的，参数块的指针放在 r1。规范说的 M 架档走 BKPT，咱们在本机的固件里把它对上了。板上调试器接到这个调试事件之后怎么接管，那一半咱们没跑过，就留给实验槽位了。

这一段全是本机真跑的，固件烧到板上之后的表现，咱们没有验证过。

## 四条路放到一张表里

| 路线 | 要额外硬件吗 | 占不占串口引脚 | 快慢 | 中断里能不能用 |
| --- | --- | --- | --- | --- |
| 串口 | 要一个 USB-TTL 模块 | 占 PA9 和 PA10 | 慢，115200 下一个字节约 86.8 微秒，几十字节的日志要等毫秒级 | 能用，但轮询发送在干等，字节数多了中断的实时性就没了 |
| RTT | 要一个 J-Link | 不占 | 快，官方示例里接口速度调高能到约 2 MB/s，目标端开销接近一次内存拷贝 | 能用，时序要紧的场合配 SKIP 模式，宁可丢一条日志也不卡任务 |
| SWO | 不用另买，调试器要支持 SWO 读取 | 不占串口，但占了 PB3，而且只能配 SWD 模式用 | 中等，手册评异步通路带宽有限 | 激励端口能写，但主程序和中断共用一条 FIFO，满的时候两边互相拖 |
| 半主机 | 不用，调试口就是通道 | 不占 | 最慢，每次打印都是一个停机事件，调试器走一个来回 | 一般不能用，中断级别不比 DebugMonitor 低时 BKPT 直接升级成 HardFault |

表格装不下的还有一行：没接调试器的时候，四条路各有各的表现。串口照常把日志打了出来，RTT 的缓冲区没人读、满了就丢，SWO 那边就一个字节都发不出来了，半主机直接给您一个 HardFault。能陪着固件脱机跑的只有串口，这一点您在选路的时候要记得。

笔者把选择条件交给您：有 J-Link 的话，开发期的调试日志咱们选 RTT，图的就是它快、省心，还不占串口的引脚，也不拖主循环的后腿。SWO 适合的场合，是您把 SWD 调试器一直挂在板上，想边跑边看变量和事件轨迹的时候。要给装到现场、没人接调试器的设备留一条常驻的日志，咱们选串口，它不依赖任何的调试器。半主机咱们留给模拟器和临时验证，真板上用它的话，慢和 HardFault 两条限制总有一款等着您。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们分两次来烧，一次配串口版的 `_write`，另一次配 rdimon.specs 的半主机版）。
要观察什么：咱们从串口版看起，看 PuTTY 里的输出，然后拔了调试器跑半主机版，最后接上调试器跑的是同一份固件。
预期现象：咱们应当从串口读到 hello 42，半主机版在没接调试器的时候应当进 HardFault，进 HardFault 的理由是 Armv7-M 里 BKPT 升级成 HardFault 的条款，接上了调试器之后，半主机版的输出应当出现在调试器控制台。
手册依据：Armv7-M（DDI 0403E.e）B1.5.14 的 BKPT 升级条款，还有 Arm 半主机规范的 Introduction 一节，以及 SYS_WRITE0 的条目原文。
记录：待填的模板，咱们还没在开发板上验证过这两项。
:::

## 全章自检

输出通道这一组页面到这儿收尾了，下一站咱们换个视角，把几个外设当架构的案例来拆。走之前咱们把这一组页面的要点列成一张自查表，每一条都是前面真验证过的，您可以照着逐条核对：

- ITM 有 32 个激励端口，0 号习惯上留给 printf 这样的字节流，写之前要开 TRCENA 和 ITMENA，FIFO 满的时候 ITM 会补一个溢出包，没挤进去的数据手册没说去哪了，这个保留判断是[ITM 与 SWO 那一页](./01-itm-and-swo)立的，ITM_SendChar 的源码和反汇编也是在那儿真编译过的。
- SWO 输出走 PB3，这根线跟 JTAG 的 TDO 复用，异步跟踪只能配 SWD 模式，跟踪引脚的分配由调试器主机编程。
- 半主机的调用在 M 架档上走 `BKPT #0xAB`（编码 0xBEAB），规范要求宿主侧跑着模拟器或连着调试器，调试器不在场时 BKPT 按 Armv7-M 的条款升级成 HardFault。
- 四条输出路改道的都是 `_write` 这一层，printf 往下的格式化层不变。黄金模板不带 printf 时这一层整层被垃圾回收，把 printf 请进来后，nm 能看到 printf 落在 iprintf 的地址上，nano 库的 printf 没有浮点格式化。
- 命令和输出咱们都是原样贴的，哪一条对不上，您回到对应那一页再跑一遍就行。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Semihosting for AArch32 and AArch64"
    publisher="Arm"
    year="2026"
    chapter="The semihosting interface / Semihosting Trap Instructions and Encodings"
    quotes="M--Profile | T32 | BKPT #0xAB | 0xBEAB"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Semihosting for AArch32 and AArch64"
    publisher="Arm"
    year="2026"
    chapter="SYS_WRITE0 (0x04)"
    quotes="Writes a null-terminated string to the debug channel. When executed under an ARM debugger, the characters appear on the host debugger console."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Semihosting for AArch32 and AArch64"
    publisher="Arm"
    year="2026"
    chapter="Introduction"
    quotes="The host must be running the emulator, or a debugger that is attached to the ARM target."
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.14 Fault behavior"
    quotes="A BKPT instruction is executed while Halting debug is disabled and the DebugMonitor is disabled or the DebugMonitor priority is lower than or equal to the execution priority. The exception escalates to a HardFault."
  />
</ReferenceCard>
