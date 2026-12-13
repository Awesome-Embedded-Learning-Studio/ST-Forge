---
title: 一张 4GB 的地图：地址是门牌号，不是内存的尺寸
description: Armv7-M 把 4GB 地址空间切出的八个分区、PPB 这 1MB 里住的内核外设、External 区与 FSMC 的关系，以及读一处保留地址当场报出的访问故障。
chapter: 3
order: 1
tags:
  - blue-pill
  - memory
difficulty: beginner
---

# 一张 4GB 的地图：地址是门牌号，不是内存的尺寸

C 语言的硬件侧面那一章收尾的时候留过一个没算完的问题：GPIOC 为什么住在 0x40011000，隔壁的 GPIOB 为什么是 0x40010C00。当时咱们说好了，要等内存映射摊开大图的时候再手算核对它们，这一章就是摊图的地方。摊图之前咱们还得把一笔数算清：数据手册里这颗芯片只给了咱们 64 KB 的 Flash 加 20 KB 的 SRAM，满打满算是 84 KB 的实际存储，可它的地址地图却画到了 4GB，中间差着五万倍的量级（后面[存储器物理一章](../03-memory-physics/)还会回来把这笔家底重算一遍）。这一页咱们就办一件事：把 4GB 的地图一个区一个区认过去，认完了拿模拟器去读一处没主的地址，看看下场是什么。GPIOC 的门牌本身就是下一页的正题，[F103 在地图上的落位](./02-f103-on-the-map)里咱们一层一层加到底。

家底和地图对不上，这件事咱们不用修，它是地址这个词的用法跟咱们想的差了一层。地址从来就没承诺过自己是内存的尺寸，它其实是一套编号系统。咱们手上的 Cortex-M3 是 32 位的，32 根地址线能编出 2 的 32 次方个号，编号铺满了 4GB，至于实际接了多少存储、挂了多少外设，那是芯片厂商往编号里填东西的事。好比门牌号从 0001 编到了 9999，不代表整条街盖满了 9999 户房子。咱们这一页要看的，就是这套编号是怎么划段的，以及 ST 往哪些段里填了真东西。

## 合同切好的八个分区

分区的事得从合同查起。Armv7-M 架构手册（文档编号 ARM DDI 0403E.e）是咱们手头的合同，咱们翻到它的 B3.1 节，里面写明了整个地址空间支持八个各 0.5GB 的主分区，边界就是下面表格的样子。为了看得清楚整段，咱们把两个 0.5GB 的 RAM 区、两个 0.5GB 的 Device 区各自并成了一行<RefLink id="1" preview="ARM DDI 0403E.e, B3.1 节，Table B3-1 Armv7-M address map" />：

| 区 | 地址范围 | 大小 | 是什么 |
| --- | --- | --- | --- |
| Code | 0x00000000 至 0x1FFFFFFF | 512MB | 代码区，指令从这里取 |
| SRAM | 0x20000000 至 0x3FFFFFFF | 512MB | 片上内存区 |
| Peripheral | 0x40000000 至 0x5FFFFFFF | 512MB | 片上外设区 |
| External RAM | 0x60000000 至 0x9FFFFFFF | 1GB | 外部内存区，两段 512MB 拼成 |
| External Device | 0xA0000000 至 0xDFFFFFFF | 1GB | 外部设备区，同样两段 |
| PPB | 0xE0000000 至 0xE00FFFFF | 1MB | 内核私有外设总线 |
| Vendor | 0xE0100000 至 0xFFFFFFFF | 511MB | 厂商自定义区 |

表格摊开在咱们面前，门牌号的规律一眼就能看出来：每往上一个区，地址的高几位就跳了一档。咱们从 0x00000000、0x20000000、0x40000000 一路数下来，看到的就是地址线高位的台阶，台阶的高度决定了区有多大。分区其实并不等分，前三个区各占了 512MB，External 两兄弟各占了 1GB，到了 0xE0000000 却收窄成 1MB 的 PPB，剩下的一大段 511MB 留给了厂商。

咱们把整张地图画出来，是这么一副样子：

```mermaid
flowchart TD
    subgraph Map4G["Cortex-M3 的 4GB 地址空间"]
        C["Code 区<br/>0x00000000 至 0x1FFFFFFF<br/>512MB，指令从这里取"]
        S["SRAM 区<br/>0x20000000 至 0x3FFFFFFF<br/>512MB，片上内存"]
        P["Peripheral 区<br/>0x40000000 至 0x5FFFFFFF<br/>512MB，片上外设"]
        E["External RAM + External Device<br/>0x60000000 至 0xDFFFFFFF<br/>共 2GB，接芯片外的存储和设备"]
        PPB["PPB 区<br/>0xE0000000 至 0xE00FFFFF<br/>1MB，内核自家外设"]
        V["Vendor 区<br/>0xE0100000 至 0xFFFFFFFF<br/>511MB，厂商自定义"]
    end
    C --- S --- P --- E --- PPB --- V
```

收窄的那一下是有讲究的。PPB 是 Private Peripheral Bus 的缩写，咱们把它翻译成私有外设总线，它是内核自己的地盘。架构手册在 B3.1 节里写明了，这 1MB 里住着系统控制空间和调试部件这些贴身的外设，NVIC（嵌套向量中断控制器）和 SysTick 定时器也安在了里面<RefLink id="2" preview="ARM DDI 0403E.e, B3.1 节，Table B3-2：PPB 支持 System Control Space 与调试部件" />。ARM 把最贴身的外设安在了离自己最近的地方，ST 在这里的发言权是零。咱们其实早就进过这个区了：处理器编程模型那一篇配 SysTick 时用过的 0xE000E010 在这儿，CCR 配置寄存器的门牌 0xE000ED14 也在这儿，全都落在了 PPB 的 1MB 里面<RefLink id="3" preview="ARM DDI 0403E.e, B3.2 节地址表：SysTick 在 0xE000E010，CCR 在 0xE000ED14" />。

再往下的 External RAM 和 External Device 两块，名字里都带着 External 的字样，说的是芯片外头。F1 家的芯片想接外部 SRAM 或者 LCD 屏的时候，靠的是一个叫 FSMC 的外设（弹性静态存储控制器），它把外面接的存储器映射进 0x60000000 起的窗口。RM0008（ST 的 STM32F10x 参考手册）整本里，第 21 章整章都在讲这颗外设的接法和地址映射<RefLink id="4" preview="RM0008 Rev 21, 第 21 章 Flexible static memory controller（FSMC）" />。不过这颗外设是高密度型号才有的，咱们查过数据手册的型号对比表，FSMC 出现在 100 脚和 144 脚的封装上，48 脚的 C8T6 没有它，咱们这块 Blue Pill 上也没接外部存储，所以 External 两兄弟在咱们的地图上整块空着。FSMC 驱 LCD 那类重硬件的方向这门课不做，咱们认得门牌就够了。

## 保留地去不得：读一次试试

地图上还有大片没画的地方。表里各区之间夹着的地址、每个区内部没被占用的段落，都归了保留地。RM0008 在内存组织的部分写得很直白：凡是没分配给片上存储和外设的地址，一律算成了保留<RefLink id="5" preview="RM0008 Rev 21, 2 节 Memory organization：未分配的区域一律 Reserved" />。架构手册的口径也只说到哪儿算数，它把地址空间的哪些段落划成不能访问，留给了芯片实现自己去定<RefLink id="6" preview="ARM DDI 0403E.e, B3.1 节：哪些地址是 No-access 属于 IMPLEMENTATION DEFINED" />。保留地去不得，空口说咱们不服，咱们拿 micro-forge（本课程的模拟器）真跑一次看看下场。下面这段咱们存成 ghost.s，去读 Code 区里一段没主的地址：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x10000000      /* reserved stretch inside the Code region */
    ldr  r1, [r0]             /* read from unmapped space */
    movs r2, #0x5A            /* reached only if the read somehow succeeded */
park:
    b    park
```

```console
$ /home/charliechen/micro-forge/build/micro-forge run ghost.elf \
    --max-steps 10 --snapshot-json ghost.json
[ERROR][fault] PC=0x0800000C opcode=0x6801 kind=DataAccessFault
[ERROR][fault] PC=0x225A6800 opcode=0x0000 kind=InstructionFetchFault detail=fetch
[micro-forge] state=Faulted stop=StepError
```

输出咱们逐行认。头一行就是正主：读 0x10000000 的 ldr 咱们对着 Thumb 编码表认出了它的机器码 6801 就是 ldr r1, [r0] 的编码，执行到它当场报了 DataAccessFault，r2 的 0x5A 没等到。这样的读在真芯片上最终落到哪个状态，咱们手里没有真板的记录，架构手册又把这层留给了实现去定，所以咱们不下断言，等异常与中断那一章把取证寄存器发到咱们手上，到时候咱们再拿真板把验证补上。

第二行的 InstructionFetchFault 咱们得照实说：进异常该干的活模拟器其实都干了，压栈、取向量的活一路都干得好好的，乱地址那一跳出在了咱们自己的向量表上，因为表格里只填了头两项，故障向量的那一项是空的，取到的入口本来就没准头，真芯片上同样会这么跳。

模拟器缺的是收尾的两样。一样是跳空之后它没有进手册说的 lockup 状态。手册说的 lockup，指的是异常路上又出错时处理器停摆等救的样子。另一样出在了取指上，从位带窗口取指的活它照数据访问的路子翻译了，手册写的口径是指令访问不重映射。位带是把一个位放大成一个字的地址的重映射机制，这扇窗开在哪、怎么算，位带那一页咱们正面讲。缺的这两样毛病都记在了模拟器名下，芯片是不背的，咱们记进仪器册子（咱们给模拟器和真芯片对不上的行为记的一张清单）。这两样咱们都有去处。取指的口径咱们到时候对着位带那一页讲的这扇窗来对。lockup 的补法咱们得等取证寄存器到手之后再上真板补验。

地图的道理到这儿其实就一句话：门牌没登记过的地方，访问就成了事故。编号系统里没填东西的段落，咱们不能当留白去用，那是进去就翻车的地界。

## 地图摊开了，下一页拿它核对 GPIOC 的门牌

分区认完了，摊开的地图给咱们留了三个有用的起点，都在下面了：Code 区的 0x08000000 往后是咱们烧程序的 Flash，SRAM 区的 0x20000000 是变量住的地方，Peripheral 区的 0x40000000 是全部外设的门牌起头。起点的数怎么从地图顶上一路加到 GPIOC 的门牌，开头说好的那笔手算，咱们在下一页[F103 在地图上的落位](./02-f103-on-the-map)里一层总线一层总线地加到底。本章的自检问题收在最后一页的末尾，咱们到那儿再合上文档答题。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B3.1 The system address map（Table B3-1）"
    quotes="The address space supports eight primary partitions of 0.5GB each"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B3.1（Table B3-2）"
    quotes="1MB region reserved as the PPB. This supports key resources, including the System Control Space, and debug features"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B3.2 System Control Space"
    quotes="SysTick 0xE000E010-0xE000E0FF || 0xE000ED14 CCR Configuration and Control Register"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="第 21 章 Flexible static memory controller (FSMC)"
    quotes="Static random access memory (SRAM) || NOR Flash memory || PSRAM (4 memory banks)"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="2 Memory organization"
    quotes="All the memory areas that are not allocated to on-chip memories and peripherals are considered “Reserved”"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual (ARM DDI 0403E.e)"
    publisher="Arm"
    year="2021"
    chapter="B3.1"
    quotes="It is IMPLEMENTATION DEFINED which portions of the address space are designated: No-access, typically unpopulated parts of the address map"
  />
</ReferenceCard>
