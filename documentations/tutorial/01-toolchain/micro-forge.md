---
title: 模拟器 micro-forge 上手：跑固件、拍快照、追总线访问
description: 认识这门课的主力模拟器：它是什么、怎么从源码构建，run、dump-mem、probe 三条子命令怎么敲，快照和总线 trace 的输出咱们怎么逐行读，它跟真芯片对不上的地方咱们又记在哪里。
chapter: 1
tags:
  - toolchain
difficulty: beginner
---

# 模拟器 micro-forge 上手：跑固件、拍快照、追总线访问

这门课的主角模拟器叫 micro-forge，它在后面的两站要当主力：处理器本体那三章，快照和单步表都是咱们请它拍的，到了内存系统那一章，连总线上每一笔访问都是它替咱们报出来的。这一页咱们就把它本身交代清楚：它是什么，您怎么把它构建出来，三条最常用的命令您怎么敲，屏幕上打出来的行咱们怎么读，还有它跟真芯片对不上的地方，咱们记在哪本册子里。

## 它是什么

笔者把它跑在开发电脑上，它是一颗 Cortex-M3 内核加一块 STM32F103 的芯片，您把编译好的固件交给它，它接了固件就从复位开始跑，一条指令一条指令地替您执行，NVIC、SysTick、RCC、GPIO、USART1 这些外设它也都按寄存器级建了模，所以黄金模板这样的 HAL 固件在它身上一路畅通，SysTick 的中断照样响。它的每个环节都是确定的，同样的固件同样的步数，您跑两遍拿到的结果一个字节都不差，咱们才敢拿它的快照当证据。后面处理器站[拍第一张快照](../02-processor/01-programming-model/02-first-snapshot)的时候，咱们还会正式请它出场，咱们拿它当主验证层用。

有件事笔者得给您交个底。micro-forge 的仓库正在重写，主分支已经换成了另一颗处理器（x86-64）的模拟器，而咱们这门课用的 Cortex-M3 这一代，收在仓库的 legacy/version_1 分支里，那个分支的 README 也是这么交代的。所以您克隆下来之后，记得切回 Cortex-M3 的那个分支再构建，下面咱们写的就是这个分支的办法。

## 您怎么拿到它

它没有现成的安装包，咱们从源码构建。legacy/version_1 分支的 README 写明了两样前置条件：支持 C++23 的 GCC 14 或更高版本，还有 3.25 以上的 CMake。凑齐之后咱们就走克隆、切分支、构建这三步：

```bash
git clone --recursive https://github.com/Awesome-Embedded-Learning-Studio/micro-forge.git
cd micro-forge
git switch legacy/version_1
git submodule update --init --recursive
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j$(nproc)
```

构建跑完了，产物就是 build 目录下的可执行文件 micro-forge，咱们后面贴的每条命令都从它出发。您要是喜欢图形界面，配置的时候加上 `-DMICRO_FORGE_GUI=ON`，就能编出一个带按钮的 Qt 仪表盘，单步、运行、复位的操作它都给您备好了，寄存器您一眼就能看全。不过课程正文统一走命令行，咱们贴出来的东西才对得上，GUI 您拿它当玩具就够了。

还有一件事笔者得向您交代。笔者的机器此刻还没有装好它，因为本机的仓库正停在重写中的主分支上。所以这一页贴的每一段输出，咱们都取自这门课已经验收过的真跑记录，它们的落点在后面处理器站和内存系统站，咱们原样搬运，没有一段是笔者现在编的。

## 三条子命令

它的命令行一共三个子命令：run、dump-mem、probe。咱们一个一个过，用得最多的是 run。

```mermaid
flowchart LR
    A[固件 ELF 或 bin] --> B[micro-forge run]
    B --> C[--snapshot-json 拍快照]
    B --> D[--trace-mmio 记总线访问]
    B --> E[不带参数 跑到 Ctrl+C]
    A --> F[dump-mem 读加载后的内存]
    A --> G[probe 找它跑不了的指令]
```

### run：跑固件，拍快照

您用 run 把固件交给它，它接了命令就把固件加载进内存，又从复位开始执行它的第一条指令，默认的话它就一路跑到底。直接跑黄金模板的话它永远跑不完，因为主循环是个跑不完的死循环，所以咱们天天用的是 `--max-steps N`，用它把最多执行的指令条数限成 N，再配上 `--snapshot-json 文件名` 这样的参数，它就会在停下来时把 CPU、外设、时钟的整个状态导出成一份 JSON。验仪器的那趟长活儿（后面[编程模型那一章的开机快照](../02-processor/01-programming-model/02-first-snapshot)会正面讲它），咱们原样搬来：

```bash
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 500000 --snapshot-json gt500k.json
$ jq '{mode: .cpu.mode, pc: .cpu.pc, sp: .cpu.sp, cycles: .run.cycles,
       systick: .peripherals.systick, clock: .clock}' gt500k.json
```

```output
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → gt500k.json
{
  "mode": "thread",
  "pc": "0x080002b4",
  "sp": "0x20004fd0",
  "cycles": 500000,
  "systick": {
    "ctrl": "0x00010007",
    "load": "0x0000f9ff",
    "val": "0x000030e2"
  },
  "clock": {
    "sysclk": 64000000,
    "hclk": 64000000,
    "apb1": 32000000,
    "apb2": 64000000
  }
}
```

这几行咱们逐段认。stderr 上的 `state=Running stop=MaxSteps` 是它打的收工报告，CPU 还在正常地运行，停下来只是步数用完了，咱们没遇到事故。快照 JSON 里咱们最常看三处：cpu 段装的是寄存器，pc、sp、r0 到 r12、xpsr 都装在它的里面。peripherals 段装的是外设寄存器的当时值，systick、gpio 各自占了一节。clock 段报的是时钟树，sysclk 报的是六十四兆。这说明固件里的 SystemClock_Config，咱们眼看着它真跑过了。读 JSON 咱们交给 jq，它是个在命令行里筛 JSON 的小工具，您没装的话，apt 一行就把它装好了。

快照还有一个用法咱们得交代：咱们把 `--max-steps` 从 0 开始往上加，把快照一串连着拍了下来，咱们就得到一张完整的单步表，[编程模型那一章的开机快照](../02-processor/01-programming-model/02-first-snapshot)用的正是这个招数，连 0 步的快照它都肯给您拍，拍出来的就是寄存器的复位值。

程序出事故的时候，run 的报告就换一副脸色。后面[保留区那一页](../03-memory/01-memory-map/01-4gb-map)会带咱们读一段没人认领的地址，那趟的输出咱们原样搬来：

```bash
$ /home/charliechen/micro-forge/build/micro-forge run ghost.elf \
    --max-steps 10 --snapshot-json ghost.json
```

```output
[ERROR][fault] PC=0x0800000C opcode=0x6801 kind=DataAccessFault
[ERROR][fault] PC=0x225A6800 opcode=0x0000 kind=InstructionFetchFault detail=fetch
[micro-forge] state=Faulted stop=StepError
```

`state=Faulted stop=StepError` 告诉咱们程序没有跑完，是摔停的，前面的 `[ERROR][fault]` 每行都报出事发的 PC、当时的指令编码和故障的种类，故障的现场还会整份写进快照。怎么顺着这些行去手册里对故障的种类，[保留区那一页](../03-memory/01-memory-map/01-4gb-map)会正面带您走一遍，您照着走就行。

### --trace-mmio：把总线的每笔访问记下来

run 还带一个咱们追总线用的参数 `--trace-mmio`，开了之后它就把总线上每笔读写都报出来，地址、值、宽度、收货的外设全在一行里。后面[总线旅程那一页](../03-memory/02-bus-matrix/04-journey-of-a-store)会带咱们现编一个写输出寄存器的小固件，咱们管它叫 odr.elf，把它跑出来的那段输出原样搬来：

```bash
$ /home/charliechen/micro-forge/build/micro-forge run odr.elf \
    --max-steps 5 --trace-mmio
```

```output
[micro-forge] state=Running stop=MaxSteps
[RD] 0x08000008 = 0x00004902 (H) OK FlatMemory
[RD] 0x08000014 = 0x40011000 (W) OK FlatMemory
[RD] 0x0800000A = 0x00002201 (H) OK FlatMemory
[RD] 0x0800000C = 0x00000352 (H) OK FlatMemory
[RD] 0x0800000E = 0x000060CA (H) OK FlatMemory
[WR] 0x4001100C = 0x00002000 (W) OK GPIOC
[RD] 0x08000010 = 0x000068CB (H) OK FlatMemory
[RD] 0x4001100C = 0x00002000 (W) OK GPIOC
```

它一行报一笔访问的细节，咱们拿中间的 `[WR] 0x4001100C = 0x00002000 (W) OK GPIOC` 给您做个样子：RD 和 WR 分的是读和写，访问了哪个地址、搬了什么值，都按顺序排在它的后面，括号里的字母记的是宽度，H 记的是半字，W 记的是字，OK 表示这笔访问是顺利的，行尾的 GPIOC 是接住这笔访问的外设，落在普通内存上的访问则标 FlatMemory。这些行都打在 stderr 的流里，所以咱们常用管道接个 grep，只看外设的地址段，`--trace-mmio 2>&1 | grep "0x400[12]"` 这个写法您直接拿去用。

容量上还有一件事咱们得知道：这批记录在内存里是个只留最近 256 笔的环形缓冲，跑满之后旧的笔就被挤掉，收工的时候它一次性全打出来。跑长固件想看某一段的话，咱们就得分窗跑，[时钟门控那一页](../03-memory/02-bus-matrix/05-clock-gating)到时会正面示范这个跑法：每回用 `--max-steps` 卡住要看的那个位置，各看各的窗口。256 这个数是笔者到源码里核过的，legacy/version_1 分支的 cli/main.cpp 源码里写着 `kEventCap = 256`，咱们敢写它就有出处。

### dump-mem：读加载后的内存

dump-mem 干的事简单：它把固件加载进内存，然后按您给的地址和长度读一段出来，十六进制和 ASCII 各摆了一份。咱们把 0 地址和 Flash 开头各读 16 个字节的那两笔搬来：

```bash
$ /home/charliechen/micro-forge/build/micro-forge dump-mem \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --addr 0x00000000 --len 16
$ /home/charliechen/micro-forge/build/micro-forge dump-mem \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --addr 0x08000000 --len 16
```

```output
00000000: 00 50 00 20 D5 01 00 08 1D 02 00 08 1D 02 00 08 |.P. ............|
08000000: 00 50 00 20 D5 01 00 08 1D 02 00 08 1D 02 00 08 |.P. ............|
```

每行的开头是地址，中间是逐字节的十六进制，行尾竖线里装的是同一批字节的 ASCII 长相，打不出来的字符就用点号占位。要提醒您的是，dump-mem 读的是固件刚加载完、一条指令还没跑的状态，您想看程序跑过之后的内存，还是得靠 run 拍下的快照。至于 0 地址和 0x08000000 为什么读出同一串字节，后面[boot 窗口那一页](../03-memory/01-memory-map/03-boot-window)会拿这同一个实验给咱们正面讲，咱们在这儿就不重复了。

### probe：找它自己跑不了的指令

第三个子命令 probe 是个自检的工具，它的跑法是 `micro-forge probe 固件 [--max-steps 1000000]`。它把固件整个跑了一遍，遇到自己不认识的指令也不停下，记下了这笔然后跳过去接着跑，收工时它就报出每种不认识的编码、被执行了多少次、头一回出现在哪个地址。您接了新板子或者新固件，想知道模拟器啃不啃得动这样的固件，probe 一趟跑完就见分晓了。

这个用法笔者得如实交代：这门课已经写出的页面没有贴过 probe 的真输出，笔者此刻手头也没有可执行文件，所以这一段咱们只写到用法为止，跑出来长什么样，等您构建好了，第一手就归您看。模拟器啃不动固件的情形倒是真遇到过一回，那次是 run 摔在没人认领的地址上，就是上一节搬的那段 fault 输出。

::: details 实验记录（待补）
验证层：模拟器（咱们本机构建好 micro-forge 之后跑）。
要观察什么：咱们拿黄金模板固件跑一趟 probe，看它报不报缺失的指令编码。
预期现象：咱们预期它报 no missing opcodes，理由是黄金模板已经让 run 跑过了五十万步没摔在解码上。
手册依据：这件事属于工具的行为，依据是仓库 cli/main.cpp 里 probe 模式的实现，芯片的手册不管它。
记录：待填的模板，咱们还没在模拟器上跑过这一趟。
:::

## 它的边界，咱们都记在仪器册子里

工具跟真芯片对不上的地方，处理器站和内存系统站讲到的时候，咱们遇到一处就记一处，记在本课程叫仪器册子的清单里，册子的名字和第一行是[流水线那一章讲读 PC 的页面](../02-processor/02-pipeline/02-pc-plus-four)起的。您拿模拟器当证据之前，把这本册子翻上一遍是值得的，这里咱们就把各页记下的边界归拢给您，多数记在咱们叫仪器册子的清单里，每行都能点回当场验它的页面：

- 读 PC 的取证别走 mov 的路子，它在模拟器里少加了 4。add 的情况读 PC 那一页没摆出数据，咱们不敢替它打包票（[读 PC 那一页](../02-processor/02-pipeline/02-pc-plus-four)）。
- 它报的 cycles 数的是执行的指令条数，周期它不数，时序层它是盲的（[跳转代价那一页](../02-processor/02-pipeline/03-branch-cost)）。
- 快照里的 xpsr 只带标志位和 T 位，IPSR 那几位它没有建模（[xPSR 那一页](../02-processor/01-programming-model/05-xpsr-and-thumb)）。
- bl 写 LR 不带末位的 Thumb 标签，跳转目标它也不查标签，两头都松（[LR 那一页](../02-processor/02-pipeline/04-lr-and-write-buffer)）。
- 错对齐的多寄存器访存它不拦，ldm、push 这类要等真板才见分晓（[对齐那一页](../02-processor/03-assembly/05-alignment)）。
- 摔进没人认领的地址之后它不进 lockup 状态，从位带窗口取指它也照数据访问的路子翻译了（[保留区那一页](../03-memory/01-memory-map/01-4gb-map)）。
- 位带写值的规则它做的是非零就置位，不照手册看第 0 位，分家的另一半要真芯片裁决（[位带那一页](../03-memory/01-memory-map/04-bit-band)）。
- 取指它一次取半个字，真芯片按词取，trace 里标 (H) 的行就是它的手笔（[三个口那一页](../03-memory/02-bus-matrix/01-three-ports)）。
- APB 桥的写值加倍变换它没有建模，窄的访存到外设一律拒收，报 DataAccessFault（[桥那一页](../03-memory/02-bus-matrix/03-bridges-and-mount-table)）。
- 外设的时钟门控它没有建模，没开时钟的写入在它那里照样落地（[时钟门控那一页](../03-memory/02-bus-matrix/05-clock-gating)）。
- 程序跑着的时候它没有暂停注入的口子，GDB 改内存那类活咱们在[GDB 点灯那一页](../03-memory/01-memory-map/05-gdb-poke-led)把它认给了真板层。

这本册子是活的，咱们往后每章遇到新的对不上，就接着往这本册子里记新的一行。您自己用的时候也一样，快照里的数跟手册对不上，您别急着改自己的理解，翻翻册子看是不是仪器的脾气，翻不到的话您再起疑。

## 下一页

仪器交代齐了，工具链这一章还有一件板子上的事要办：固件跑起来了之后，咱们怎么看它往串口里打的字。下一页咱们去认 [J-Link RTT 调试指南](./jlink-rtt)，那是调试器替咱们开的另一条观察通道。
