---
title: 总线矩阵上的第二位主人
description: DMA 凭什么能在处理器不插手的时候搬数据。这一页接着总线矩阵那页留的名字，列出总线矩阵上的主设备名单，对比 CPU 与 DMA 发起读写的方式，再回到头文件和模板固件里核对 DMA 寄存器组住在哪、固件现在链接了哪些 DMA 符号。
chapter: 8
order: 1
tags:
  - blue-pill
  - dma
difficulty: beginner
---

# 总线矩阵上的第二位主人

这一页咱们回答两个问题：DMA 是什么，它凭什么能在处理器不插手的时候把数据搬好。外设这一章是选读的，您把前面各章的必修内容读完就已经够用了，您想整章跳过去也可以，等您写到要跟串口、ADC 这类外设打交道的时候再回来补，咱们来得及。

DMA 是 Direct Memory Access 的缩写，中文的叫法是直接存储器访问，名字里扛事的是“直接”两个字：数据从一处去另一处的时候，路上不必再过 CPU 的手。[内存系统一章的总线矩阵那页](../../03-memory/02-bus-matrix/02-matrix)咱们给它报过一个名字，总线矩阵上的第二位主人，当时说它占着独立的主设备席位，主场留给了外设这一章。这一页咱们接着这个名字往下写，把主设备名单、寄存器地址和固件里的符号一项一项对给您看。

## 主人的身份是怎么当上的

咱们把当时的报名场景回想一下。总线矩阵那页咱们数过名单，您手里这块 C8T6 是中等容量器件，矩阵上坐着三位主人：内核的 D-Code 口、内核的 System 口，还有一位就是 DMA1 了。从设备那边是 SRAM、Flash 和两座 AHB 到 APB 的桥，咱们知道它们只会应答，自己是开不了口要总线的。身份的差别咱们一眼就看得出来：DMA1 是主人，它跟 CPU 一样是能主动发起读写的角色。

这个身份差别正是 DMA 的能耐来源。咱们把 CPU 搬一个字节的流程摆开给您看：它自己发出读的请求，把字节取回来放进它的寄存器，再发出写的请求送过去，一来一回占了 System 口两趟。换成 DMA 来干的话，这一读一写它自己就能发出去了，CPU 就完全不用管了。

这段的出处咱们也交代一下，是 RM0008（ST 的 STM32F10x 参考手册，咱们手里是 Rev 21）第 3.1 节系统架构里的一段 DMA bus 的介绍：它把 DMA 的 AHB 主接口接进总线矩阵，矩阵管的是内核系统总线与 DMA 主总线之间的访问仲裁，用的排法是轮转算法（Round Robin），一圈一轮地换，谁也没有特殊的位置。原文的两句咱们搬进了文末参考卡，您点开就能对到原句<RefLink id="1" preview="RM0008 Rev 21, 3.1 节，DMA bus 与 BusMatrix 两段" />。

13 章 DMA 功能描述的开头还写了一段，咱们把原文的意思搬进了参考卡：DMA 控制器跟 Cortex-M3 内核共用系统总线来做直接搬运，CPU 和 DMA 同时想去同一个地方（内存或者外设）的时候，DMA 的请求可能让 CPU 在若干总线周期里够不着系统总线，兜底的是矩阵的轮转排班，它保证 CPU 至少拿到系统总线一半的带宽，内存和外设两边都算了在内<RefLink id="2" preview="RM0008 Rev 21, 13.3 节：共用系统总线、轮转排班、CPU 保底一半带宽" />。

13.1 节的引言还写了它管的是哪些传输，咱们给您念一下：外设与内存之间、内存与内存之间的高速传输都归它管，传输交给 DMA 之后就不需要 CPU 参与了，CPU 的资源省下来干别的。

咱们把三位主人、从设备和桥画成图给您看。图里 I-Code 的线您留意一下，它没进矩阵的门，它在保什么，[内存系统一章讲三个总线口分工的那页](../../03-memory/02-bus-matrix/01-three-ports)讲过：

```mermaid
flowchart LR
    DC["内核 D-Code 口"] --> FLITF["Flash 接口"]
    IC["内核 I-Code 口"] -. 直通 .-> FLITF
    SYS["内核 System 口"] --> BM["总线矩阵<br/>轮转仲裁"]
    DMA["DMA1<br/>7 条通道"] --> BM
    BM --> SRAM["SRAM"]
    BM --> FLITF2["Flash"]
    BM --> BR["AHB 到 APB 的桥"]
    BR --> APB["APB1 与 APB2 的外设"]
```

图对应的是 RM0008 第 3.1 节图 1（中等密度器件的系统架构那一幅）的样子，高密度和互联型器件才有的 DMA2、FSMC 咱们都去掉了。咱们想一步给您看：正因为取指不进矩阵排队，CPU 去给一大块数据做 CRC 校验（一种逐块核对数据有没有传错的算法）、还得顺手响应按键的事儿，这样的活儿它才干得成，取指的路 DMA 再忙也抢不走。

## 在头文件里认它的寄存器

手册的话说完了，咱们回到电脑上，拿真实的头文件核对一遍。咱们让探测脚本把 CMSIS 器件头文件的路径打出来，用法是 path 加仓库内的相对路径：

```bash
.dsh/rewrite/tools/firmware_probe.sh path Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

咱们拿着这个路径，在这个头文件里 grep DMA1 的基地址定义，结果贴给您：

```bash
grep -n "DMA1_BASE\|DMA1_Channel.*_BASE\|define DMA1 \|define DMA1_Channel1 " \
  third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
614:#define DMA1_BASE             (AHBPERIPH_BASE + 0x00000000UL)
615:#define DMA1_Channel1_BASE    (AHBPERIPH_BASE + 0x00000008UL)
616:#define DMA1_Channel2_BASE    (AHBPERIPH_BASE + 0x0000001CUL)
617:#define DMA1_Channel3_BASE    (AHBPERIPH_BASE + 0x00000030UL)
618:#define DMA1_Channel4_BASE    (AHBPERIPH_BASE + 0x00000044UL)
619:#define DMA1_Channel5_BASE    (AHBPERIPH_BASE + 0x00000058UL)
620:#define DMA1_Channel6_BASE    (AHBPERIPH_BASE + 0x0000006CUL)
621:#define DMA1_Channel7_BASE    (AHBPERIPH_BASE + 0x00000080UL)
675:#define DMA1                ((DMA_TypeDef *)DMA1_BASE)
676:#define DMA1_Channel1       ((DMA_Channel_TypeDef *)DMA1_Channel1_BASE)
677:#define DMA1_Channel2       ((DMA_Channel_TypeDef *)DMA1_Channel2_BASE)
678:#define DMA1_Channel3       ((DMA_Channel_TypeDef *)DMA1_Channel3_BASE)
679:#define DMA1_Channel4       ((DMA_Channel_TypeDef *)DMA1_Channel4_BASE)
680:#define DMA1_Channel5       ((DMA_Channel_TypeDef *)DMA1_Channel5_BASE)
681:#define DMA1_Channel6       ((DMA_Channel_TypeDef *)DMA1_Channel6_BASE)
682:#define DMA1_Channel7       ((DMA_Channel_TypeDef *)DMA1_Channel7_BASE)
```

咱们跟着 `AHBPERIPH_BASE` 往上翻，它在同一份头文件的 584 行，咱们算给您看：它的值是 `PERIPH_BASE + 0x00020000UL`，所以 DMA1 的寄存器组从 `0x40020000` 起步。这个数跟 RM0008 的存储器映射表 Table 3 对得上，表里 `0x4002 0000 - 0x4002 03FF` 一行的名字就是 DMA1<RefLink id="3" preview="RM0008 Rev 21, 3.3 节 Table 3：DMA1 在 0x4002 0000，RCC 在 0x4002 1000" />。它的邻居 RCC（复位和时钟控制外设、门牌 `0x40021000`）也在同一段 AHB 地盘上，所以 CPU 配置它的时候不用过桥。同一张表里还有 `0x4002 0400 - 0x4002 07FF` 一行写的是 DMA2，可它是高密度和互联型器件才有的座位，咱们这颗 C8T6 的芯片里没有这块地界，那段地址是保留区。

通道的定义咱们也核了。七个通道的基地址从 `+0x00000008` 起步，您算一下相邻两行的差，每个隔了 `0x00000014`，也就是说每个通道占的是二十个字节。步距的来历咱们在结构体定义里找到了，sed 截出来的原文贴给您：

```bash
sed -n '290,302p' third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
typedef struct
{
  __IO uint32_t CCR;
  __IO uint32_t CNDTR;
  __IO uint32_t CPAR;
  __IO uint32_t CMAR;
} DMA_Channel_TypeDef;

typedef struct
{
  __IO uint32_t ISR;
  __IO uint32_t IFCR;
} DMA_TypeDef;
```

一个通道住的是四个 32 位寄存器，咱们逐个念给您：CCR 是这个通道的配置寄存器，CNDTR 存着还没搬完的数据个数，CPAR 是外设那头的地址，CMAR 是内存那头的地址。您一算就能看出一桩小事：四个寄存器占十六个字节，相邻通道却隔了二十个字节，中间差的四个字节在 RM0008 的 Table 80（13.4.7 节 DMA 寄存器映射）里标着保留，咱们看到 `0x014` 是 DMA_CMAR1，`0x018` 标着的是保留区，`0x01C` 才轮到 DMA_CCR2 的位子，步距就是这么来的<RefLink id="3" preview="RM0008 Rev 21, 13.4.7 节 Table 80：DMA_CMAR1 在 0x014，DMA_CCR2 在 0x01C" />。`DMA_TypeDef` 里的两个寄存器全片只有一份，分工咱们也交代一下：ISR 是七个通道的中断标志集中摆在一起，IFCR 的用处是把标志清掉。

一次搬运的动作 RM0008 在 13.3.1 节也定了：DMA 从 CPAR 或 CMAR 指的地址把数据装进来，存到另一头的地址去，然后它就把 CNDTR 减了一，CNDTR 减到零这一趟就搬完了。方向、宽度、循环模式的那些配置位都住在 CCR 里，它们是下一页[通道、方向、宽度与循环模式](./02-channels-and-transfer)的主题，咱们到那儿细看。

::: warning
DMA1 的时钟也归 RCC 管。同一份头文件的 1261 行往后有 `RCC_AHBENR_DMA1EN`，注释写的是 DMA1 clock enable，位置在 AHB 时钟使能寄存器的第 0 位。第 3 章讲时钟使能前置性的[那一页](../../03-memory/02-bus-matrix/05-clock-gating)认过的老要求在这儿照样生效：您不把这个位写 1，往 DMA1 寄存器里写的值就落不了地。您用 HAL 库的话，这一步由 `__HAL_RCC_DMA1_CLK_ENABLE()` 替您做了。
:::

## 固件里的 DMA 现在是什么样

咱们再拿黄金模板的固件看一眼，DMA 相关的东西现在有没有被链接进去：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm | grep -i dma
```

```output
0800021c W DMA1_Channel1_IRQHandler
0800021c W DMA1_Channel2_IRQHandler
0800021c W DMA1_Channel3_IRQHandler
0800021c W DMA1_Channel4_IRQHandler
0800021c W DMA1_Channel5_IRQHandler
0800021c W DMA1_Channel6_IRQHandler
0800021c W DMA1_Channel7_IRQHandler
```

咱们数出七个中断处理函数，地址全是同一个 `0800021c`，类型标的是 W，weak 的缩写，弱符号说的就是它。咱们把这个现象讲给您听：启动文件里提前占好了这些位子，模板固件没用到 DMA 的地方，所以中断一进来就落到那个默认的死循环处理函数里。哪天咱们的代码要用 DMA 中断，咱们自己写一个同名函数，这时候链接器就会拿咱们写的强符号把它替下去，这套强弱符号的游戏咱们在[链接一章讲强符号与弱符号的章节](../../06-linking-and-runtime/01-build-pipeline/02-sections-and-symbols)见过全貌。

CPU 和 DMA 同时去同一个地方时 CPU 要等总线周期这件事，咱们在电脑上看不见，得让 DMA 真的在搬货才能观察，所以咱们把它留成了下面的槽位。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，接好了调试器）。
要观察什么：咱们让 DMA1 从 SRAM 搬一大块数据到外设，同时咱们用调试器反复读程序计数器和 DWT 周期计数器（DWT 是内核的调试组件，周期计数器是它数 CPU 跑过的拍数的寄存器，第 7 章的[周期计数器那页](../../07-debug/02-halt-breakpoints-watchpoints/04-cycle-counter)写过它），量一段循环代码跑完花了多少拍。
预期现象：咱们按 RM0008 13.3 节的口径推，程序计数器一路往前挪了，循环耗的拍数比没有 DMA 抢的时候多一些，可涨幅到不了翻倍，因为矩阵给 CPU 保了至少一半带宽。
手册依据：RM0008 Rev 21 的 13.3 节，DMA 与内核共用系统总线、轮转排班、CPU 保底一半带宽的那一段。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.1 节（内存与总线架构），DMA bus 与 BusMatrix 两段"
    quotes="The BusMatrix manages the access arbitration between the core system bus and the DMA master bus. The arbitration uses a Round Robin algorithm. || DMA bus: This bus connects the AHB master interface of the DMA to the BusMatrix which manages the access of CPU DCode and DMA to SRAM, Flash memory and peripherals."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="13.1、13.3、13.3.1 节"
    quotes="Direct memory access (DMA) is used in order to provide high-speed data transfer between peripherals and memory as well as memory to memory. Data can be quickly moved by DMA without any CPU actions. || The DMA controller performs direct memory transfer by sharing the system bus with the Cortex-M3 core. || The bus matrix implements round-robin scheduling, thus ensuring at least half of the system bus bandwidth (both to memory and peripheral) for the CPU."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3 节存储器映射 Table 3 与 13.4.7 节 Table 80"
    quotes="0x4002 0000 - 0x4002 03FF: DMA1 || 0x4002 0400 - 0x4002 07FF: DMA2 || 0x4002 1000 - 0x4002 13FF: Reset and clock control RCC"
  />
  <ReferenceItem
    id="4"
    author="ST 社区维护的 CMSIS 器件头文件"
    title="stm32f103xb.h"
    publisher="STM32CubeF1 仓库 Drivers/CMSIS/Device/ST/STM32F1xx/Include"
    chapter="第 584、614 到 682、1261 行与 DMA_Channel_TypeDef 结构体"
    quotes="#define AHBPERIPH_BASE (PERIPH_BASE + 0x00020000UL) || #define DMA1_BASE (AHBPERIPH_BASE + 0x00000000UL) || typedef struct { __IO uint32_t CCR; __IO uint32_t CNDTR; __IO uint32_t CPAR; __IO uint32_t CMAR; } DMA_Channel_TypeDef; || #define RCC_AHBENR_DMA1EN ... DMA1 clock enable"
  />
</ReferenceCard>
