---
title: "预取缓冲区：两块 64 位的垫子，顺序流不罚拍"
description: "FLITF 的两块 64 位预取块怎么把等待拍垫回来，它为什么只伺候指令取指，以及 FLASH_ACR 里那几个开关什么时候能动"
chapter: 3
order: 3
tags: [blue-pill, memory]
difficulty: intermediate
---

[上一页](./02-wait-states)咱们算到末尾，留了一个没展开的地方：64 MHz 的工程插了两等待，每一次真的去 Flash 取指，内核理论上就得多付两拍的工夫。但是咱们也说了，顺序流的取指其实用不着全额付这笔钱，因为取指的前头有垫子接着。垫子长什么样，它凭什么能把罚拍垫回来，什么时候这个便宜又会落空，这一页咱们把这些问题看明白。看明白了它，您就能解释黄金模板开到 64 MHz 之后，跑顺序代码为什么没有慢到纸面上那么难看，也能解释跳转一多的时候，咱们占的这个便宜为什么就站不住。

## 规格：两块 64 位，一趟搬两个词

垫子的规格，RM0008（STM32F103 的参考手册）写得短，咱们把它背下来就好：预取缓冲区备的是两块，每一块的宽度是 64 位<RefLink id="1" preview="RM0008 Rev 21, 3.3.3 Reading the Flash memory" />。PM0075（ST 的 Flash 编程手册）给得更细一些，咱们数得出来每块是 8 个字节，而且两块还是直接映射的<RefLink id="2" preview="PM0075, 2.2.1 Instruction fetch" />。咱们把单位折一下，每块的 8 个字节折出来正好是 64 位，所以两本书说的是同一副骨架，这个数咱们逐字对过，两边的口径对上了。

这副骨架怎么把等待拍垫回来，咱们顺着取一趟指的过程走一遍。Flash 出一趟门的带宽，正好够它一次搬回满满的一整块，因为块的宽度跟 Flash 自己的带宽是配好的。内核取指却是按 32 位的词来的，所以一趟搬回来的其实是两个词：头一个词当场交货，第二个词坐在垫子上等着咱们伸手来要。等内核伸手要下一个词的时候，Flash 的另一趟早就出发了，就算这一趟罚的是两拍，在它回来之前的这几拍里，垫子上坐着的那个词也一直在供数，咱们看到的流水线一步没停。备两块的用意也在这个次序里：一块还在供数的时候，另一块就腾出地方装新货，咱们看到供数和装货同时进行着，供数就断不了流。

PM0075 还给了一个量级的说法：这套机关的加速比在两倍上下，条件是咱们把代码按 64 位边界对齐排布<RefLink id="2" />。两倍咱们不必当准数记，因为那是手册按理想条件给的口径，但是方向是对的：64 MHz 加两等待的工程，只要顺序流占了大头，垫子就把大头垫了回来。

垫子轮换的节奏，咱们画成了图，交货的路咱们画成实线，装货的路画成虚线：

```mermaid
flowchart TD
    RD["Flash 读出一趟：罚两拍，整块 64 位搬回"]
    subgraph Blocks["FLITF（Flash 接口）预取块：两块 64 位"]
        F0["第 0 块：词 1 还坐在块里，词 0 走向队列"]
        F1["第 1 块：腾出地方装新货"]
    end
    subgraph PFU["内核预取单元：三词队列"]
        P0["词 0 执行中"]
        P1["空槽位"]
        P2["空槽位"]
    end
    RD -.->|"第 0 块供数时，第 1 块装下一块的新货"| F1
    F0 -->|"内核伸手，词 0 当场交货"| P0
```

咱们把图里的两条路放在一起看。实线是交货的路，词 0 当场交了货，词 1 还留在第 0 块里等咱们伸手再交。虚线是装货的路，咱们看到第 1 块趁第 0 块还在供数就腾出地方装新货，等待拍就藏在装货占用的那段时间里，没有落到流水线的头上。

## 两级中转：FLITF 的块在前，PFU 的队在后

读到这儿您可能觉得这套机关眼熟。处理器本体的流水线那一篇里，咱们认过内核自己的预取单元 PFU，它肚子里养着一条三词深的队列，咱们看到它一个词一拍就交出去，这段机关记在 Cortex-M3 技术参考手册第 1 章的预取单元一节<RefLink id="3" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, 1.5 Prefetch Unit" />。三词队列跟 64 位的块是上下游的两级：指令流从 Flash 进流水线的路上要过两道中转，头一道是 FLITF（Flash 接口）的 64 位块，第二道才是内核 PFU 的三词队列。

两级各归各家的书管，这个分工咱们得记清，因为它决定了您以后查文档要去翻哪一本。ARM 的书管 PFU，那是内核里的取指机关，放在谁家的芯片上都长一个样。ST 的书管 FLITF，那是 ST 盖的 Flash 接口楼，等几拍的口径、垫子有多宽，都是它说了算。等几拍是 ST 定的，取指的队伍怎么排是 ARM 定的，两本书各记各的一段，谁也替不了谁。

## 只伺候 I-Code，数据排在前面

垫子不是什么访问都伺候的，咱们把手册的原文端出来看。RM0008 写得直白：预取块只给走 I-Code 总线的指令取指用，数据访问走的是 D-Code 总线，两边的仲裁就做在 Flash 接口里，偏向的是数据访问<RefLink id="1" />。字面量池（编译器把常量集中存放的那块只读数据）和常量表走的正是 D-Code，这一点 PM0075 也点了名<RefLink id="2" />。

数据访问的待遇就不同了，咱们顺着这个安排想一遍就通。预取垫的是顺序流的指令，毕竟您写的顺序流一遇上跳转，垫子里装好的货说倒就倒，所以预取本来就带着作废的风险。数据访问却往往是马上等着用的，读进来的字面量下一拍就要喂给运算。要是让指令的预取插了队、让等着用的数据干等，这笔买卖咱们怎么算都不划算，所以仲裁偏了数据，是拿不确定性大的那头让确定性大的这头。

预取的收益也就跟流水线绑在了一起。顺序流里的跳转一多，作废重取的次数就多，垫子的存货一次次倒掉重来，两等待的罚拍就一次次露出来。咱们自己能做的一件事是少跳：条件很短的分支，写成 IT 块的条件执行，跳转本身就不发生了，垫子里的货不倒，咱们看到的命中率也就稳了。IT 块是 Thumb-2 的 If-Then 指令。Thumb-2 是 Cortex-M3 执行的指令集的名字，IT 块在这套指令里最多让跟在后面的四条指令各自带上条件，咱们在 Armv7-M 架构手册里查得到它<RefLink id="4" preview="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e, A7.236 IT" />。省掉作废后重新装填的那笔开销，流水线那一篇讲跳转代价的时候算过，这一页又添了一层：跳转变少了，垫子的便宜咱们才占得久。

## 开关与时机：复位就是开的，平常别碰

垫子的开关住在 FLASH_ACR 里，就是上一页认过的 0x40022000 那个头一个门牌。bit 4 的名字是 PRFTBE，咱们把它记成预取的使能开关。bit 5 的名字是 PRFTBS，它是只读的镜子，照出预取现在的状态。这颗寄存器复位后装的是 0x00000030，bit 4 与 bit 5 咱们读出来都是 1，RM0008 的位表跟正文都交代了，垫子复位后就是开着的<RefLink id="1" />。咱们顺带留意一句，黄金模板什么都没配，垫子也一直在干它的活。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：上电复位之后、时钟配置还没跑之前，咱们读一次 0x40022000 处的 FLASH_ACR。咱们要看的就是 PRFTBE 的使能开关跟 PRFTBS 的状态镜子。
预期现象：咱们读到的数是复位值 0x0000 0030。咱们读出来 bit 4 跟 bit 5 都是 1，预取的两面就对上了。
手册依据：RM0008 Rev 21 的 3.3.3 节，FLASH_ACR 的寄存器表在里头。表里写的复位值是 0x0000 0030，咱们把 PRFTBE 记成预取的使能位，把 PRFTBS 记成预取的状态位。
记录：咱们还没在开发板上验证过，留一份空的模板在这儿，跑通了随手填。
:::

动开关的时机，手册把咱们卡得很死。RM0008 写了，预取缓冲只能在 SYSCLK 低于 24 MHz、AHB 又没有分频的时候开关，动它的地方通常在初始化例程里，芯片还跑在 HSI 的 8 MHz 上<RefLink id="1" />。还有一条方向相反的硬要求，AHB 用了不等于 1 的分频时，咱们就得让预取保持开着<RefLink id="1" />。这个硬要求的理由咱们接得上：等待的档位是照 SYSCLK 的周期定的，AHB 一分了频，HCLK 慢了下来而 SYSCLK 没动，两套口径的差就得靠垫子来抹平，这时候把垫子撤了，供数就要断了。咱们平常写的工程两样都不沾，开关咱们也不去碰，让它开着就是了。

::: details 实验记录（待补）
验证层：真板（咱们用 DWT 的周期计数器计数，DWT_CYCCNT 的地址是 0xE0001004）。
要观察什么：在 SYSCLK 低于 24 MHz 且 AHB 不分频的允许窗口里，咱们让同一段顺序代码跑两个配置，一个把 PRFTBE 置了 1，预取是开着的，另一个把 PRFTBE 清了 0，预取是关着的。咱们数一数两边各花多少周期。
预期现象：预取开着的时候，垫子把等待拍垫了回来，咱们看到的周期数明显更少。预取关掉了以后，每一次取指咱们都得按等待付全款，看到的周期数涨上去，手册给的量级在两倍上下。
手册依据：咱们从 RM0008 Rev 21 的 3.3.3 节读到，有了预取缓冲，CPU 的执行更快。同一节还写了，咱们只能在 SYSCLK 低于 24 MHz 的时候开关预取，而且 AHB 又没有分频的时候才动它。加速比在两倍上下的口径，咱们在 PM0075 的 2.2.1 节里对过。DWT_CYCCNT 的说明，咱们按 Cortex-M3 技术参考手册（ARM DDI 0337E）来，读它的 DWT 寄存器表。
记录：咱们还没在开发板上验证过，留一份空的模板在这儿，跑通了随手填。
:::

ACR 里还剩 HLFCYA 一位咱们没有认，在这儿咱们认个脸熟就走。它管的是半周期访问：主频在 8 MHz 以下、AHB 没有分频的时候，Flash 的一次读出用半个周期就够了，开它图的是省电，RM0008 还补了半周期跟 AHB 分频合不来的限制<RefLink id="1" />。它跟预取是错开用的场合，黄金模板跑的是 64 MHz，咱们这点频率跟它沾不上边。

## 真实节奏留给板子

两等待加预取的条件下，顺序的代码到底慢了几个拍，这一页咱们给不出数，拍脑袋编出来的数咱们也不给。模拟器在时序层是盲的，等待和预取的时序它都没有建模，这一点流水线那一篇是真跑认过的。数得出来的家什在板子上，是内核自带的 DWT 周期计数器，替咱们给指令周期计数，咱们到调试系统那一章再学怎么开它、怎么读它。咱们在这里把机制记牢就好：64 MHz 的工程比零等待的想象世界慢出来的部分，大头由垫子垫了回来，小头落在了跳转上。

::: details 实验记录（待补）
验证层：真板（咱们用 DWT 的周期计数器计数，DWT_CYCCNT 的地址是 0xE0001004）。
要观察什么：64 MHz、两等待的配置下，咱们数一数一段跳转很少的顺序代码折算到每条指令的真实周期数。
预期现象：每条指令的均摊周期数比零等待理想口径的一拍要高，但是远低于每次取指都加付两拍的纸面数。垫回的那一部分，咱们在板子上量得出来。
手册依据：RM0008 Rev 21 的 3.3.3 节写了，块的宽度跟 Flash 的带宽相配，咱们一趟读出就能换上一整块新货。零等待的口径跟等待开销的对照，咱们按 Cortex-M3 技术参考手册（ARM DDI 0337E）来，读它的 1.6.5 节 Two wait states flash。DWT_CYCCNT 的说明，咱们在这本手册第 11 章的 DWT 寄存器表里查得到。
记录：咱们还没在开发板上验证过，留一份空的模板在这儿，跑通了随手填。
:::

垫子的事到这儿就走完了。Flash 那边的字要等两拍，垫子把顺序流垫了回来。那往 SRAM 写一个字节要不要等呢？SRAM 走的是另一条路子，它连等待的概念都没有，字节的进出也很自在。下一页咱们到 [SRAM](./04-sram) 上看看它的自在是什么样。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2018"
    chapter="3.3.3 嵌入式 Flash，读 Flash 小节"
    quotes="Prefetch buffer (2 x 64-bit blocks): it is enabled after reset; a whole block can be replaced with a single read from the Flash memory as the size of the block matches the bandwidth of the Flash memory || The prefetch block is used for instruction fetches through the ICode bus. Arbitration is performed in the Flash memory interface, and priority is given to data access on the DCode bus || The prefetch buffer must be switched on/off only when SYSCLK is lower than 24 MHz || The prefetch buffer must be kept on when using a prescaler different from 1 on the AHB clock"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx Flash programming manual"
    publisher="ST"
    year="2018"
    chapter="2.2.1 Instruction fetch"
    quotes="The prefetch buffer is 2 blocks wide where each block consists of 8 bytes. The prefetch blocks are direct-mapped || This implies that the acceleration ratio will be of the order of 2 assuming that the code is aligned at a 64-bit boundary for the jumps"
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual, r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.5 Prefetch Unit"
    quotes="The PFU buffers up to three word fetches in its FIFO, which means that it can buffer up to three Thumb-2 instructions or six Thumb instructions"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2010"
    chapter="A7.236 IT"
    quotes="A 16-bit If-Then instruction that makes up to four following instructions conditional"
  />
</ReferenceCard>
