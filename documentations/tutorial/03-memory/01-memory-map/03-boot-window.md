---
title: 0x00000000 是一扇窗：BOOT 引脚决定它对准谁
description: 上电取向量的 0 地址里并没有自己的存储，它是别名窗口，BOOT 引脚在复位瞬间决定窗后接的是 Flash、系统存储器还是 SRAM。
chapter: 3
order: 3
tags:
  - blue-pill
  - memory
difficulty: beginner
---

# 0x00000000 是一扇窗：BOOT 引脚决定它对准谁

[上一页](./02-f103-on-the-map)把 F103 住人的三处落位一路算到了寄存器的门牌上，可地图的起点 0x00000000 还没交底。问题在这一页摆给您：咱们的程序烧在 0x08000000，向量表也摆在 0x08000000 的地方，可处理器上电取向量的地方是 0 地址。栈顶的初值和复位向量，怎么会出现在 0 地址上？

答案其实分两层。底层是架构的规定：Armv7-M 架构手册的 B1.5.5 节写复位行为，复位后的取词动作写在 TakeReset 伪代码里，SP_main 从向量表的头一个词读进来，复位后跳去的地址从向量表的第二个词读进来<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.5 Reset behavior, TakeReset()" />。向量表基址寄存器 VTOR 复位后的值是 0x00000000，所以处理器上电读的正是 0 地址起的两个词。这两句话咱们在处理器本体一章的编程模型篇里见过，当时只当它是硬件行为记下了，至于 0 地址里为什么会有内容，地址层的原因就归这一页回答。

上层的规定是 ST 补的。0x00000000 这块地皮底下，F103 并没有装一块属于它自己的存储，它其实是一扇别名窗，窗后接的是谁，由 BOOT 引脚在复位瞬间采到的电平定。RM0008 的 3.4 节 Boot configuration 给出了完整的开关表<RefLink id="2" preview="RM0008 Rev 21, 3.4 节 Boot configuration（Table 9）" />，咱们把它抄成中文：

| BOOT1 | BOOT0 | 启动的存储 | 0 地址的窗对准谁 |
| --- | --- | --- | --- |
| 任意 | 0 | 主 Flash | 0x08000000 起的主 Flash |
| 0 | 1 | 系统存储器 | 0x1FFFF000 起的系统存储器 |
| 1 | 1 | 片上 SRAM | 0x20000000 起的 SRAM |

咱们再看 ST 为什么要把启动起点做成一扇能换接的窗。难处在架构的地界划分上，咱们看它的条文：Armv7-M 把 0x00000000 起的 512MB 划成了 Code 区，复位向量只能在 Code 区的地界里取，咱们在 RM0008 里读到的原话把这层因果说得直白，Cortex-M3 的 CPU 取复位向量走的是 ICode 总线（CPU 专门取指令用的总线），所以启动空间只能开在 Code 区<RefLink id="2" />。可芯片要干的活不止一种，平常的时候它从 Flash 跑您的程序，串口烧录的时候它又得从系统存储器起一个引导程序，两个起点要是都想顶在 0x00000000 这个地址上，靠搬数据是做不到的，ST 给出的办法就是 BOOT 引脚加这扇窗，起点地址不动，换的是窗后接的那块存储。

采样的时机手册也写明了：BOOT 引脚上的电平，是复位后系统时钟 SYSCLK 的第 4 个上升沿锁下来的，从低功耗的 Standby 模式唤醒的时候还会重新采一次。这里有个后果您得留意，拨动板上的 BOOT 跳线之后，您得让芯片复位一次，否则窗后还是旧的接法，程序跑着的时候拨跳线是变不了窗的。整套接法咱们画成图：

```mermaid
flowchart LR
    R[复位] --> S["采样 BOOT1 BOOT0<br/>复位后第 4 个 SYSCLK 上升沿锁存"]
    S -->|BOOT0 = 0| F["窗对准主 Flash<br/>0x08000000"]
    S -->|BOOT0 = 1 BOOT1 = 0| Y["窗对准系统存储器<br/>0x1FFFF000"]
    S -->|BOOT0 = 1 BOOT1 = 1| M["窗对准 SRAM<br/>0x20000000"]
    F --> V["0 地址读栈顶初值<br/>4 地址读复位向量"]
    Y --> V
    M --> V
```

::: warning
BOOT0、BOOT1 的电平是复位瞬间锁存的，改了跳线之后必须复位才生效。您以后串口烧录的时候把 BOOT0 拨到 1 却发现芯片照旧跑老程序，多数是忘了按复位。
:::

咱们日常用的是头一种接法，BOOT0 接 0 的时候，窗后接的是主 Flash，RM0008 的原话说，Flash 的内容两头都访问得到，一头落在 0x00000000 的地址上，另一头落在 0x08000000 的地址上<RefLink id="2" />。系统存储器那一档是串口烧录的门路，它的住址咱们在[Flash 的地形那一页](../03-memory-physics/01-flash-terrain)已经认过，烧录流程的走法这一页就不展开，因为它牵扯系统存储器里那段引导程序怎么跑，启动与时钟一章里讲三种启动模式的那一页会接着讲。SRAM 那一档咱们很少碰上，RM0008 还给它附了一句提醒：从 SRAM 启动时，咱们得在初始化代码里把向量表搬到 SRAM，再拿 VTOR 把基址改了，因为 SRAM 的本体只挂在 0x20000000 上<RefLink id="2" />。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读内存的读数就行）。
要观察什么：BOOT0 拨到 1、BOOT1 拨到 0，复位之后咱们用调试器从 0x00000000 读 16 个字节。
预期现象：咱们读回的内容应当和 0x1FFFF000 起的 16 个字节一致，因为这一档窗对准的是系统存储器。
手册依据：RM0008 Rev 21 的 3.4 节 Boot configuration，咱们查的是里面 Table 9 的 System memory 一行，它的条件是 BOOT0 拨 1、BOOT1 拨 0。
记录：咱们还没在开发板上验证过，空的模板留在这里，等以后咱们填。
:::

咱们不空口说它是窗，拿模拟器看一眼窗后的实况。micro-forge 的 dump-mem 子命令能把固件加载后的内存读出来，咱们把 0 地址和 0x08000000 各读 16 个字节，摆在一起对了个数：

```console
$ /home/charliechen/micro-forge/build/micro-forge dump-mem \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --addr 0x00000000 --len 16
00000000: 00 50 00 20 D5 01 00 08 1D 02 00 08 1D 02 00 08 |.P. ............|
$ /home/charliechen/micro-forge/build/micro-forge dump-mem \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --addr 0x08000000 --len 16
08000000: 00 50 00 20 D5 01 00 08 1D 02 00 08 1D 02 00 08 |.P. ............|
```

两份的内容一模一样，连一个字节的差都没有。头四个字节 00 50 00 20 按小端读回来的数是 0x20005000，那是栈顶的初值。紧跟着的 D5 01 00 08 读回来是 0x080001d5，它是复位向量的值，正是黄金模板那一章从 0x08000000 抠出来的头两个词。模拟器默认按 BOOT0 接 0 的接法布线，所以 0 地址这扇窗对准了 Flash，咱们透过窗看到的向量表，就是 0x08000000 上的内容本身。编程模型篇里的那两句话到这儿有了地址层的解释：处理器上电从 0 地址取向量，取到的其实是 Flash 开头的内容。

还有一个补笔咱们得交代。0 地址这扇窗管的只是复位那一瞬间处理器去哪儿找向量表，等您的程序跑起来之后，向量表是可以搬家的，办法是这样的：Armv7-M 给了咱们 VTOR 这个寄存器，它住在 0xE000ED08 的地址上，是软件可写的，您把基址改到哪儿，取异常向量的路也就跟着改到哪儿<RefLink id="1" preview="ARM DDI 0403E.e, B3.2.5 VTOR，复位值 0x00000000" />。它对基址的对齐有要求，得按向量表的大小向上取 2 的幂来对，这里咱们只认下它的存在，搬表要动对齐计算和初始化的顺序，到异常与中断站里讲向量表的那一页再展开。

复位向量的最低位，咱们顺带认一下。0x080001d5 的末位是 1，这个 1 并不是地址的一部分，它是 Thumb 状态的标记：Armv7-M 写明了向量表里装地址的条目 bit[0] 必须置 1，异常进入的时候，硬件也是照着这个 1 去定 EPSR 里的 T 位（EPSR 是可执行程序状态寄存器，咱们要认的 T 位就住在它里面），咱们把地址末位的 1 认作标记就行<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.3 The vector table" />，真正的跳转地址，是把它按 2 对齐抹掉之后的 0x080001d4。

到这里您可以把这一页的主张收成一句话：0 地址的窗后头没有一块独立的存储，BOOT 引脚拨动的是接线的方向，数据倒是没挪过地方。地图起点处的这个机关认完了，下一页咱们去办本章的正事，讲的是[位带](./04-bit-band)，把一个位放大成一个字的门牌。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.3, B1.5.5, B3.2.5"
    quotes="SP_main = MemA_with_priv[vectortable, 4, AccType_VECTABLE] AND 0xFFFFFFFC&lt;31:0&gt; || VTOR reset value 0x00000000"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.4 Boot configuration"
    quotes="The values on the BOOT pins are latched on the 4th rising edge of SYSCLK after a reset || the main Flash memory is aliased in the boot memory space (0x0000 0000), but still accessible from its original memory space (0x800 0000) || When booting from SRAM, in the application initialization code, you have to relocate the vector table in SRAM"
  />
</ReferenceCard>
