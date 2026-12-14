---
title: 内核侧的三个口：一张图分出三条道
description: 内核伸出的 I-Code、D-Code、System 三个总线口各管哪段地址、按访问身份怎么分道，以及取指为什么全按词宽走。
chapter: 3
order: 1
tags:
  - blue-pill
  - memory
difficulty: beginner
---

# 内核侧的三个口：一张图分出三条道

内存映射那一篇把 4GB 的地图摊开了，咱们也都认过门牌，咱们知道 Flash 住在 0x08000000，也记得 SRAM 住的是 0x20000000。不过门牌只回答了东西住在哪，怎么到它没回答。上一章收尾的时候，咱们把这个问题压到了这一章头上：一条往 GPIO 的 ODR 写数的指令，它的数到底怎么从流水线一路走到 0x4001100C 的门牌底下。答案得从路上的事说起，路的第一段就铺在内核里头。这一页咱们把内核伸出来的三个总线口认清楚，它们各管哪段地址、按什么身份分道，认完它们的地盘之后，下一页咱们再看这些口出了内核接的是谁。

## 三个口，各管一片地界

Cortex-M3 内核往片子里伸了三个总线口，名字咱们讲编程模型的时候都见过了，写出来的是 I-Code、D-Code 和 System。编程模型那一篇讲冯诺依曼折中的时候留过话头，合同层面画的是同一张不分家的 4GB 地图，施工层面内核备的是三条总线口，三条口接到 Flash 和 SRAM 上的走法留到了这一章来摊图，咱们现在摊的就是它。Cortex-M3 技术参考手册（r1p1 的文档号是 ARM DDI 0337E）的第 14 章给它们划了地盘，咱们翻开它对着看。

I-Code 是一条 32 位的 AHB-Lite 总线。AHB-Lite 咱们得配一句白话，它是 Arm 的片上总线规范 AMBA 里 AHB 协议的简化版，只留一个说话的主设备。I-Code 的活只有一件，它管的是从代码存储区取指令和取向量，地盘是 0x00000000 到 0x1FFFFFFF 的一段。出了这段它不去，数据访问它也是不拉的<RefLink id="1" preview="ARM DDI 0337E, 14.3 节 ICode bus interface" />。

D-Code 一样是 32 位的 AHB-Lite 总线，咱们看它的地盘，还是代码存储区那 0x00000000 到 0x1FFFFFFF 的一段，不过它拉的是数据。您 C 语句里写的字面量、编译器塞进 Flash 的常量表，咱们读它们走的就是这个口。调试器对代码区的访问也记在它名下，只是它排在内核自己的访问后面<RefLink id="2" preview="ARM DDI 0337E, 14.4 节 DCode bus interface" />。

System 口也还是一条 32 位的 AHB-Lite，剩下的一切都归它管：0x20000000 到 0xDFFFFFFF 的地带，加上 0xE0100000 往上的地段。咱们数数它的住户，SRAM 的门牌在里面，全部外设的门牌也在里面，外部空间的门牌也在里面，它拉的东西既有指令也有数据，向量取数它也是照接的<RefLink id="3" preview="ARM DDI 0337E, 14.5 节 System interface" />。同一个口里还排了座次，咱们翻手册能读到它的次序，数据访问排的是头一位，指令和向量取指排的是第二，调试排的是末尾，所以取指跟数据在这个口里狭路相逢的时候，让路的是取指。

咱们把三个口的分工收成一张表，后面的旅程咱们要拿它对个数：

| 口 | 地盘 | 拉什么货 |
| --- | --- | --- |
| I-Code | 0x00000000 到 0x1FFFFFFF | 取指和取向量，按 32 位的词取指，不拉数据 |
| D-Code | 0x00000000 到 0x1FFFFFFF | 到代码区取数，字面量池走它 |
| System | 0x20000000 到 0xDFFFFFFF，0xE0100000 往上 | SRAM、外设、外部空间的指令和数据，位带翻译也在这 |

三个口的走向，咱们画成图是这么一副样子：

```mermaid
flowchart LR
    CORE["Cortex-M3 内核"]
    IC["I-Code 口<br/>取指与取向量"]
    DC["D-Code 口<br/>代码区取数"]
    SYS["System 口<br/>指令加数据"]
    CODE["代码存储区<br/>0x00000000 - 0x1FFFFFFF<br/>Flash 住这里"]
    SYSRAM["SRAM<br/>0x20000000 起"]
    PERIPH["外设区<br/>0x40000000 起"]
    CORE --- IC --- CODE
    CORE --- DC --- CODE
    CORE --- SYS --- SYSRAM
    SYS --- PERIPH
```

## 分道看身份，地址一样也能分家

表里藏着咱们这一页最要紧的一个机关，分道的依据是访问的身份，地址落在哪反倒不参加判断。咱们拿同一个地址来试，取指和取数就各走各的道。比如 0x08000008 这个地址，CPU 到这里取的是指令，它走的是 I-Code，您的代码要是从这里读一个存好的常数，读数走的就是 D-Code。两笔访问的门牌一个字都不差，道却分了家。

咱们到后面那一页“一条 store 的完整旅程”，拿真跑的总线 trace（模拟器把每一笔总线访问按发生顺序记下来的清单）把这个机关当场验一遍，取指走的是哪条道、字面量读数走的又是哪条道，两笔住的都是代码区里的，咱们对着 trace 能把它们分开。

位带的事也归到咱们前面的图里。内存映射那一篇认过的位带别名区，铺在 0x22000000 和 0x42000000 起的两段，您往别名区的某一个位写数，得有人把它翻译成对实体区里那个字节的读改写，干翻译这活的是 System 这个口，手册把位带访问的控制逻辑记在 System 接口名下<RefLink id="3" preview="ARM DDI 0337E, 14.5.2 节 Bit-band accesses" />。咱们看三个口里谁管杂活，管杂活的只有它一个，跟它的名字倒是相称。

## 取指按词来，流水线按条吃

I-Code 的取法里有一条值得咱们单独看一眼，手册写明这个口上的取指全是词宽的，它一次搬一个 4 字节的词<RefLink id="1" preview="ARM DDI 0337E, 14.3 节，All fetches are word wide" />。一个词装得下两条 16 位的 Thumb 指令，内核肚子里还垫着一条三格深的取指缓冲，取回来的词在缓冲里排队，流水线一条一条地领。所以咱们跑 16 位程序的时候，一次到货的是两条指令并成的一个词，取指不必每条指令一趟一趟地跑，缓冲装满了取指就歇着，等流水线把存货领走了它再开工。

手册的取法跟咱们在编程模型那一篇见过的一笔旧话能对上，单步表里 PC 挪一步走的是 2 字节，供给它的取指却是按词来的，中间的这笔换算就发生在取指缓冲里。那模拟器是怎么取的呢，micro-forge 的实现是一次取半个字，它报出来的 trace 里，取指行标的是 (H) 半字（括号里的 H 就是它标半字的记号），一笔取指搬的是一条 16 位指令。这个差别咱们记进仪器册子（咱们随手记模拟器跟手册对不上的地方的清单），等旅程那一页对着 trace 数的时候，两边数字的差别就有出处了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们靠调试器把取指的行为看清楚）。
要观察什么：咱们想看 I-Code 上一次词取指搬走两条相邻的 16 位指令，取指缓冲怎么吸收流水线的消耗。
预期现象：咱们按手册的口径推，顺序执行的 16 位代码取指的趟数应当减半，相邻的两条指令通常并进同一笔词取指里。咱们这个推算默认存储侧零等待，Flash 有等待拍的时候节拍还得另算。
手册依据：ARM DDI 0337E 的第 14.3 节，咱们在里面能读到 All fetches are word wide 的原文，还有取指缓冲的说明。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 出了内核，接的是谁

三个口认完了，咱们回头看看还没答的那半个问题。0x4001100C 是外设区的门牌，往它写数的访问走 System 口，可 System 口出了内核就一头接到 GPIO 上吗？接的不是。咱们把中间的路数数，内核和这些从设备的中间还站着两样东西，一座总线矩阵和两座 AHB 到 APB 的桥。矩阵管的是多位主人怎么共享同几条从设备，桥管的是高速干线怎么接慢速支路。下一页咱们就去认矩阵，看它凭什么让取指不排队、让数据去排队。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="14.3 ICode bus interface"
    quotes="The ICode interface is a 32-bit AHB-Lite bus interface. Instruction fetches and vector fetches from Code memory space (0x00000000 - 0x1FFFFFFF) are performed over this bus. || All fetches are word wide."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="14.4 DCode bus interface"
    quotes="The DCode interface is a 32-bit AHB-Lite bus. Data and debug accesses to Code memory space (0x00000000 - 0x1FFFFFFF) are performed over this bus."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="14.5 System interface"
    quotes="Instruction and vector fetches, and data and debug accesses to the System memory space, 0x20000000 - 0xDFFFFFFF, 0xE0100000 - 0xFFFFFFFF, are performed over this bus. || The System bus interface contains control logic to handle unaligned accesses, FPB remapped accesses, bit-band accesses, and pipelined instruction fetches."
  />
</ReferenceCard>
