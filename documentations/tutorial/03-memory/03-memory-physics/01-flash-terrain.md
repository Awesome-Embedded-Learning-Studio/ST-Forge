---
title: Flash 的地形：主块按页划，信息块另有住处
description: Flash 主存储块按页划分的格局、信息块里住着的系统存储器与选项字节，以及拿黄金模板固件算一算页占用。
chapter: 3
order: 1
tags:
  - blue-pill
  - memory
difficulty: beginner
---

# Flash 的地形：主块按页划，信息块另有住处

总线矩阵那一篇收工的时候，路算是铺完了：一条 store 指令怎么从内核一路走到外设，咱们跟着走了一个来回。内存映射那一篇摊开的 4GB 地图上，每个地址在图上一样平坦，可地址底下铺的材质并不相同，Flash 铺的是一种，SRAM 铺的又是另一种，外设区干脆连存储的资格都没有。快慢是路面自己的事，地图说了不算。这一章咱们把三种路面挨个敲一遍，咱们头一脚落在 Flash 上，SRAM 和外设区排在咱们后面几页。

为什么 Flash 排在头一个？因为它是您程序真正住的地方，编译出来的每一条指令、每一个常量，都躺在 0x08000000 起的这块存储里。Flash 读出比 SRAM 慢这件事您绕不开，您后面算等待拍、算启动流程、算烧录时间，全都得照它的时序来定。这一页咱们只看地形。这块存储怎么划分，旁边还住了谁，Flash 接口自己的寄存器又在哪儿，咱们一样一样过。至于 Flash 读出慢、要插等待拍的事，这一页咱们不动它，这笔就留给下一页的[等待周期](./02-wait-states)专门去算。

## 主存储块：中容量的页是一千字节一格

咱们用的参考手册叫 RM0008，它面向的就是整条 F1 产品线，咱们见过的 STM32F101xx 到 STM32F107xx 都在内。它的第 3.3.3 节把 Flash 的组织写得很整齐：整个 Flash 分成主存储块（main memory block）和信息块（information block）两部分，咱们从主块看起。中容量器件的每页（page）是 1 KB，家族里最大的排到 128 页<RefLink id="1" preview="RM0008 Rev 21, 3.3.3 节，Table 5" />。C8T6 这颗芯片按中容量的规则组织、实装了 64 KB，落到咱们头上就是 0x08000000 起的 64 页，页 0 的地址从 0x08000000 排到 0x080003FF，往后的页就一页一页接着往下排。页的划分笔者拿编程手册 PM0075 跟 RM0008 对了个数，这本手册专门讲 STM32F10xxx 的内嵌 Flash 怎么编程，两本说的是同一件事<RefLink id="2" preview="PM0075 Rev 2, 1.2 节 Flash module organization（Table 3）" />。

页这个单位在咱们手里可不是摆设。Flash 的擦除以页为单位，写保护的起算单位也是页，两件事都整页整页地来。您想把某一页抹掉重写，您就得整页擦，页里别的数据陪着一起清空。擦除和编程的具体步骤，咱们得动 FLASH_CR 和 FLASH_KEYR 这些寄存器。怎么解锁、怎么擦一页、怎么按半字写进去，咱们留到讲外设的那一章再碰它们，那一页把这些操作一项一项写给您看，收在选读的 Flash 与备份章里。您现在跳过去或者以后再读都行，这一页把地形记下就行。

咱们把地形画出来，是这么一副样子：

```mermaid
flowchart TD
    subgraph FlashSpace["Flash 的地界"]
        M["主存储块：0x08000000 起<br/>64 页，每页 1 KB<br/>您的程序住这里"]
        S["系统存储器：0x1FFFF000 起<br/>2 KB，出厂烧好在系统编程（ISP）bootloader"]
        O["选项字节：0x1FFFF800 起<br/>16 字节，读保护与写保护的配置"]
    end
    F["Flash 接口 FLITF 的寄存器<br/>0x40022000 起，头一个寄存器是 FLASH_ACR"]
    M --- F
    S --- F
    O --- F
```

图里下方的 Flash 接口寄存器，咱们后面单开一节去认它们的地址和名字。

## 信息块：主块之外住了两户

主块之外还有一块别的地方，RM0008 给它的名字是信息块（information block），咱们进去看看，里头住了两户人家<RefLink id="1" preview="RM0008 Rev 21, 3.3.3 节" />。

头一户住的是系统存储器（system memory），占着 0x1FFFF000 起的 2 KB 地界，ST 出厂时在里面烧好了一段在系统编程（ISP）bootloader。BOOT0 拨到 1、BOOT1 拨在 0 的时候，启动的差事落到它头上，芯片就从串口把固件收了进来，这就是您不接调试器也能串口烧录的来由。BOOT1 要是也拨到了 1，起步的地址就换到 SRAM 上去了。0 地址处的别名映射怎么翻转，[内存映射一站讲 0 地址这扇别名窗的那一页](../01-memory-map/03-boot-window)里展开。三种启动模式怎么拨，则在启动与时钟一章讲三种启动模式的那一页里讲。

住的另一户是选项字节（option bytes），占的是 16 个字节，地址住在 0x1FFFF800 到 0x1FFFF80F 的这一带。咱们看它的排布，按 PM0075 的组织表来对：一个原码字节配上自己的反码字节，一对凑一个 16 位的半字，两对凑一个 32 位的词<RefLink id="2" preview="PM0075 Rev 2, Table 8 选项字节组织" />。为什么每个字节都带一个反码的影子？读它的一方拿原码和反码当场对一遍，对不上就知道配置读坏了，这是存储关键配置的一种自校验手段。

四个词按地址排下来，咱们挨个点齐：

- 0x1FFFF800 这个词排着头，装的是读保护 RDP 加用户配置 USER。
- 0x1FFFF804 这个词留给您自己用，Data0、Data1 两个自由字节住在里面。
- 0x1FFFF808 和 0x1FFFF80C 两个词归写保护，WRP0 到 WRP3 排在里面。

## 写保护与读保护：按页设防

写保护的粗细咱们在这儿数一数。中容量器件的分工是，一位 WRPx 护住的是 4 页，四个 WRP 字节凑齐了 32 位，正好把家族里中容量最多的 128 页护了个满<RefLink id="2" preview="PM0075 Rev 2, 2.4.2 节，写保护粒度为一次四页" />。C8T6 的 64 页用不满它们，WRP0 到 WRP3 就有了富余，不过配置的位置是按家族规则排好的。

读保护 RDP 管的是另一头，它拦的是调试器把 Flash 的内容读走。RDP 一旦设了防，您接上调试器想看 Flash 里的固件，读到的只是拒绝。这些配置改完了之后，咱们得复位一次它才装载，PM0075 在 RDP 和写保护的设置流程里都写明了，改配置和配置生效是分开的两步<RefLink id="2" preview="PM0075 Rev 2, 2.4.1 与 2.4.2 节，设置后需系统复位重新装载" />。

## Flash 接口：寄存器住在 0x40022000

地形图的收尾还有一块，是 Flash 接口自己的。RM0008 的系统架构图里给它标了 FLITF 这个名字，全称写的是 Flash memory interface，翻译过来的中文是 Flash 存储器接口，它的寄存器们住在 0x40022000 起头的地方<RefLink id="1" preview="RM0008 Rev 21, 3.3.3 节，Flash memory interface registers" />。这一区里的寄存器，咱们每个都能叫出名字，就像门上的门牌，头一块门牌写的是 FLASH_ACR，咱们把它翻译成 Flash 访问控制寄存器。这一页咱们只认个门牌，下一页算等待拍的时候，要动的正是这个寄存器里的 LATENCY 三位，到时候咱们逐位看它。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：复位之后咱们马上用调试器读一次，读的是 0x40022000 处的 FLASH_ACR。
预期现象：咱们读到的数是 0x0000 0030，也就是 LATENCY 的三位为 000（复位后主频还是 8 MHz 的高速内部时钟 HSI，这正好落在零等待的档位上），PRFTBE 的预取使能位为 1，PRFTBS 的状态位也翻成 1，半周期的 HLFCYA 位为 0。
手册依据：RM0008 Rev 21 的 3.3.3 节，Flash access control register（FLASH_ACR）的寄存器表，复位值写的是 0x0000 0030，PRFTBS 是预取缓冲区（Flash 接口里垫读出速度的两块缓冲，本章后面单开一页讲它）的状态位。
记录：咱们还没在开发板上验证过，留一份空的模板在里头，等以后咱们填。
:::

## 拿固件在页上落个户

光看手册说了不算，咱们拿黄金模板的固件在页上算一算占用。占用的尺寸表，拿 arm-none-eabi-size 一条命令就拿到了，它是 binutils 里读出编译产物各段占多少字节的工具：

```console
$ cd /home/charliechen/ST-Forge/project/0_template/build
$ arm-none-eabi-size STM32F1.elf
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	STM32F1.elf
```

咱们把这三列换算到页上。text 加 data 的 3024 字节住在 Flash，占的是 0x08000000 到 0x08000BCF 这段地址，用 1024 的页长一除，算出来的商是 2，余下来的数是 976，占的是页 0、页 1、页 2 三页，页 3 往后全是空的。黄金模板那一章贴过的 map 文件里那段节地址表，记着 .data 的装载地址 0x08000bc4，正好落在页 2 的后半段，咱们换的口径跟它对得上。SRAM 那边的 data 加 bss 一共 16 字节，20 KB 的地界还剩得宽裕。

擦和写的慢有个对照可看：数据手册 DS5319（STM32F103x8/B 的数据手册）的电气特性表里，页擦除的额定时间是 20 到 40 毫秒，16 位一次的编程花 52.5 微秒上下<RefLink id="3" preview="DS5319 Rev 20, 5.3.9 节 Memory characteristics（Table 28）" />。这个量级的慢，咱们跑程序的时候感觉不到，因为执行的活儿只读不写，写的活儿全在烧录和未来的参数存储里。

地形就敲到这里。您回头看一眼上面的地形图，问题就冒出来了：同是存储器，SRAM 那边的访问一步不用等，Flash 这边读一个字却要等上几拍的工夫，这个差是怎么补上的？答案在等待周期和预取缓冲区，下一页咱们从等待周期算起。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3 Embedded Flash memory"
    quotes="Memory organization: the Flash memory is organized as a main block and an information block || up to 16 Kb × 64 bits divided into 128 pages of 1 Kbyte each for medium-density devices"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx embedded Flash programming manual"
    publisher="ST"
    year="2012"
    chapter="1.2, 2.4, 2.5"
    quotes="In low- and medium-density devices, write protection is implemented with a granularity of four pages at a time || The read protection is activated by setting the RDP option byte and then, by applying a system reset to reload the new RDP option byte"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="STM32F103x8/B datasheet (DS5319)"
    publisher="ST"
    year="2025"
    chapter="5.3.9 Memory characteristics（Table 28）"
    quotes="tERASE: Page (1 KB) erase time, 20 to 40 ms || tprog: 16-bit programming time, typ 52.5 µs"
  />
</ReferenceCard>
