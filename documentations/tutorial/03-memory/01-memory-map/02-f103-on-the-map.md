---
title: F103 在地图上的落位：三个大数手算到底
description: F103 的 Flash、SRAM 和外设区各自落在哪个门牌，链接脚本与 CMSIS 头文件两头对数，再从 4GB 地图的顶上一路加法算到 GPIOC 的 BSRR。
chapter: 3
order: 2
tags:
  - blue-pill
  - memory
difficulty: beginner
---

# F103 在地图上的落位：三个大数手算到底

上一页把 4GB 的分区表摊开给您看了，还让咱们在保留区里真摔了一跤，读一个没登记的地址，当场就报了数据访问故障。分区咱们认完了，该回答更贴身的一问：咱们手里这块 F103C8T6，它在地图上住哪几处？这一页咱们把三处住址算出来，而且不用背，因为每一步都是咱们自己动手做的加法，一层一层从地图顶上往下算就行。

咱们这一页还顺带把一件旧事接上。C 语言的硬件侧面那一章（讲结构体指针怎么怼到寄存器上的那一章）咱们碰到过一个怪数：GPIOC 的寄存器组住在 0x40011000，隔壁的 GPIOB 却是 0x40010C00，当时咱们只能说它是手册规定的，为什么偏偏落在 0x40011000 和 0x40010C00 上，咱们留到了地图摊开的今天。等这一页收尾的时候，您拿笔就能把它们从 0x40000000 一路加出来。

## 三个大数：链接脚本里写得死死的

咱们把答案报出来。F103 真正住人的地方有三处：Flash 住在 Code 区的 0x08000000，SRAM 住在 SRAM 区的 0x20000000，全部外设挤在 Peripheral 区的 0x40000000 起。这几个数您其实早就见过，因为黄金模板那一章（咱们建项目模板的那一章）的链接脚本里就写着头两个：

```ld
MEMORY
{
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 20K
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 64K
}
```

容量 20K 和 64K 是笔者当时照着数据手册核对的，地址那一栏当时咱们只能照写。现在分区表摊开了，咱们能反过来问一句：链接器凭什么把地址写得这么死？因为链接器只认地址，它不知道芯片里焊了什么。咱们把某个段摆进 0x08000000，烧录工具干的活就是往 Flash 里写。咱们把它摆进 0x20000000，启动代码干的活就是把这段往 SRAM 里搬。地址要是被咱们写到了芯片没有的存储上，程序搬进去就没了影，跑起来咱们谁也找不到它。黄金模板那一章讲链接脚本的一页警告过的正是这件事，背后的地图，咱们今天就摊在您眼前了。

## 拿 CMSIS 头文件对一遍数

链接脚本出自咱们自己的手，所以咱们还缺一份更权威的材料来对数。咱们顺手翻黄金模板的依赖，里面有 ST 官方的 CMSIS 头文件 stm32f103xb.h。ST 把每个区的基地址都写成了宏，咱们可以直接拿来对数。笔者在头文件目录里真跑了一段 grep，把有关的定义抠出来：

```console
$ cd third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include
$ grep -n "#define FLASH_BASE\|#define SRAM_BASE\|#define PERIPH_BASE\|#define SRAM_BB_BASE\|#define PERIPH_BB_BASE" stm32f103xb.h
572:#define FLASH_BASE            0x08000000UL /*!< FLASH base address in the alias region */
574:#define SRAM_BASE             0x20000000UL /*!< SRAM base address in the alias region */
575:#define PERIPH_BASE           0x40000000UL /*!< Peripheral base address in the alias region */
577:#define SRAM_BB_BASE          0x22000000UL /*!< SRAM base address in the bit-band region */
578:#define PERIPH_BB_BASE        0x42000000UL /*!< Peripheral base address in the bit-band region */
```

头三个宏咱们跟链接脚本一对，再跟咱们这几个月写过的每个地址一对，咱们对出来的数全都对得上，因为 ST 白纸黑字写下的数，就是咱们要找的三个大数。您留意宏后面的注释，三个基地址都写着 in the alias region，意思是它是别名区里的地址。别名这个词咱们下一页要正面讲，因为 0x08000000 在有的 BOOT 档位下还会被镜像到 0x00000000 处，同一个 Flash 在地图上露出两副门牌（门牌就是咱们给地址起的叫法，上一页这么叫，咱们接着用），别名说的就是那副替身门牌。表里还有两个带 BB 字样的新面孔，咱们念作 0x22000000 和 0x42000000，它们是位带的别名区基地址，咱们在[位带那一页](./04-bit-band)正面讲它们，这一页咱们不展开。

## 从地图顶上算到 BSRR：一层一层的加法

外设区里咱们接着往下算，GPIOB 和 GPIOC 的门牌就在这层算出来。算法还是老一套的基地址加偏移，不过这次咱们从 0x40000000 的顶上算起，一层一层往下加就是咱们全部的工作。咱们把要走的四层报给您：第一层咱们算大区的门牌，第二层咱们算总线的门牌，第三层咱们算端口的门牌，到了第四层，咱们算的就是寄存器在各家端口门牌下面的偏移。头一层是大区的门牌，外设区从 PERIPH_BASE 的 0x40000000 起。第二层是总线的门牌，因为 F103 的外设分挂在三条总线上：低速的 APB1、高速的 APB2，还有一条直连内核的 AHB。咱们翻头文件的第 582 到 584 行，能看见三条总线各自的门牌宏。咱们看见 APB1 的外设就住在 0x40000000 本家，咱们又看见 APB2 的外设整体挪高了 0x10000、要去 0x40010000 才找得着，咱们顺着再数一档，就在 0x40020000 找到了 AHB 的门牌。GPIO 挂的就是当中高速的 APB2。第三层轮到端口的门牌，总线层和端口层的偏移，头文件里的写法同样直白，咱们还是拿 grep 抠出来：

```console
$ grep -n "#define APB2PERIPH_BASE\|#define GPIOB_BASE\|#define GPIOC_BASE" stm32f103xb.h
583:#define APB2PERIPH_BASE       (PERIPH_BASE + 0x00010000UL)
603:#define GPIOB_BASE            (APB2PERIPH_BASE + 0x00000C00UL)
604:#define GPIOC_BASE            (APB2PERIPH_BASE + 0x00001000UL)
```

您要是顺手把头文件里 GPIOA 到 GPIOE 的偏移都扫一遍，还能看见更整齐的规律：咱们从 A 口往 E 口数过去，每数一户咱们就往偏移上加 0x400，咱们从 0x800 一路数到 0x1800，端口在总线上排成一排等距的门牌。门牌的加法，咱们现在按报过的四层完整走一遍。第一层咱们算大区，外设区从 PERIPH_BASE 的 0x40000000 起，咱们就从它起步。第二层咱们算总线，咱们拿 0x40000000 加 0x10000，得到 APB2 总线上的外设从 0x40010000 住起。第三层咱们算端口，咱们看见端口在 APB2 总线上排排坐，C 口排在偏移 0x1000 的位置，咱们拿 0x40010000 加 0x1000，咱们得 0x40011000，这就是当年那个怪数的来历。B 口排在偏移 0xC00 的地方，咱们拿 0x40010000 加 0xC00，咱们得 0x40010C00。当年只能照写的 GPIOB 和 GPIOC，到这里都有了来历。第四层走寄存器：C 语言的硬件侧面那一章拿 offsetof 算过 BSRR 的偏移是 0x10，BSRR 就是 GPIO 端口里的置位/复位寄存器，名字从英文 Bit Set/Reset Register 缩出来的，咱们拿 0x40011000 加 0x10，咱们得 0x40011010，跟那一章在电脑上打印出来的 &GPIOC->BSRR 一模一样。整串算术咱们画成一张图，您对着看：

```mermaid
flowchart LR
    P["PERIPH_BASE<br/>0x40000000<br/>外设区起点"] -->|"+ 0x10000"| A["APB2PERIPH_BASE<br/>0x40010000<br/>APB2 总线上的外设"]
    A -->|"+ 0xC00"| B["GPIOB_BASE<br/>0x40010C00"]
    A -->|"+ 0x1000"| C["GPIOC_BASE<br/>0x40011000"]
    C -->|"+ 0x10，BSRR 的寄存器偏移"| R["&GPIOC->BSRR<br/>0x40011010"]
```

您把上面的图回看一遍，中间没有任何一步是背下来的数，因为每一个偏移都是手册和头文件给出的，加法是咱们自己动手做的。以后咱们遇到任何一个没见过的外设地址，都照这个办法算：咱们查它住哪个大区、挂哪条总线，查它在所在总线上的偏移，再查寄存器在它门牌下的偏移，四层加完就是咱们要的答案。

## Code 区里另外两处住家

Code 区里咱们还标注两处住家。一处是 0x1FFFF000 起的系统存储器<RefLink id="1" preview="RM0008 Rev 21, 3.3.3 节，Flash 组织表：System memory 0x1FFF F000 - 0x1FFF F7FF" />，ST 出厂时在里面烧好了一段串口引导程序，BOOT 跳线拨到从它启动的时候，您的程序就不跑了，改由出厂固件接手来听咱们的串口指令。ST 给这段出厂固件专门配了一本说明，系统存储器启动模式的应用笔记 AN2606，各家芯片的 bootloader 进什么条件、听什么协议，都在里面替咱们登记着，咱们真要玩串口烧录的时候再翻开它。咱们在[Flash 地形那一页](../03-memory-physics/01-flash-terrain)会带您进去量它的地界，咱们量下来是 2 KB，它跟主存储块和信息块做邻居的位置您在地图上一眼就能找到。另一处就是地图起点的 0x00000000，它名下没有一块自己的存储，是扇朝别人开的窗，0x08000000 的内容怎么从窗里露出来，[下一页](./03-boot-window)咱们专门说它。

到这里三个大数都有了着落：0x08000000 有链接脚本和头文件两头作证，0x20000000 咱们同样对过了，0x40000000 往下咱们还能一层层加到您天天在写的 BSRR。咱们以后查任何一个新外设的门牌，咱们不用再翻博客猜数，因为头文件的第 572 行到第 604 行，就是咱们这门课要用的完整地址簿。地址的来历清楚了，下一页咱们就看地图起点那扇窗。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="2.2 Memory organization, 3.3.3 Embedded Flash memory"
    quotes="System memory 0x1FFF F000 - 0x1FFF F7FF, 2 Kbytes（中容量器件的 Flash 组织表）"
  />
</ReferenceCard>
