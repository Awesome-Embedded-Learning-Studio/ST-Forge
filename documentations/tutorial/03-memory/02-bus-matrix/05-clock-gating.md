---
title: 时钟使能的前置性：上了电，寄存器才肯说话
description: 复位之后外设的时钟全关着，咱们对着地址看 HAL 的时钟使能宏，拿真固件的 trace 验开门和敲门的顺序，再在模拟器里亲手试一遍没开门的写入。
chapter: 3
order: 5
tags:
  - blue-pill
  - memory
difficulty: intermediate
---

# 时钟使能的前置性：上了电，寄存器才肯说话

上一页咱们把一条 store 送到 GPIOC 的 ODR，写缓冲、矩阵、桥每一站都拿到了落点。可路上还藏着一道手续咱们没验：桥后面的那些门牌，不是随时都收货的。手册的系统架构一节里写得白纸黑字，咱们原样转述过来：复位之后外设的时钟全都关着，SRAM 和 FLITF 是手册放行的两个例外，想用外设的时候，就得在 RCC 的使能寄存器里把它的时钟开起来<RefLink id="1" preview="RM0008 Rev 21, 3.1 节 System architecture" />。三本使能名册的名字分别是 AHBENR、APB2ENR 和 APB1ENR，外设挂的是哪条总线，咱们就去哪本名册里找它的位。转述里的 FLITF 咱们补个底，它是手册给 Flash 接口起的名字，挂载表里 0x40022000 住的 Flash 接口说的就是它，trace 里报名用 FLASH 的也是它。

对到咱们自己的地图上：GPIOC 的门开在 RCC 的 APB2ENR 里，这个寄存器咱们查到的偏移是 0x18，对上的门牌是 0x40021018，手册报的复位值是 0x00000000，第 4 位的名字叫 IOPCEN，管的正是 IO 口 C 的时钟开关<RefLink id="2" preview="RM0008 Rev 21, 7.3.7 节 RCC_APB2ENR" />。手册在 APB2ENR 的小节里还加了一条注：时钟不活跃的话，外设的寄存器咱们可能读不到，读回来的也就永远是 0x0，待会儿咱们试没开门的写入，判读靠的就是手册的注。这一页咱们就干三件事，把黄金模板里那个开门的宏对着地址分开看，拿真固件的 trace 验开门和敲门的顺序，最后在模拟器里亲手写一笔没开门的写入，看它给咱们落下个什么结果。

## 黄金模板的宏，对着地址再看一遍

黄金模板那一章说好的要看宏的展开，现在咱们对着地址来。固件里 `__HAL_RCC_GPIOC_CLK_ENABLE()` 展开后的样子，咱们抠出来看两样。头一样是宏的源码，HAL 的头文件里拢共四行：

```c
#define __HAL_RCC_GPIOC_CLK_ENABLE()   do { \
                                        __IO uint32_t tmpreg; \
                                        SET_BIT(RCC->APB2ENR, RCC_APB2ENR_IOPCEN);\
                                        /* Delay after an RCC peripheral clock enabling */\
                                        tmpreg = READ_BIT(RCC->APB2ENR, RCC_APB2ENR_IOPCEN);\
                                        UNUSED(tmpreg); \
                                      } while(0U)
```

SET_BIT 干的是读改写，READ_BIT 干的是回读。ST 自己在注释里写明了回读的用途：使能之后垫一小段延时。为什么要垫，反汇编里咱们见分晓。另一样是它在 main 里的展开，咱们从真固件里反汇编出来：

```console
$ arm-none-eabi-objdump -d --start-address=0x0800012e --stop-address=0x08000146 \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf

/home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf:     file format elf32-littlearm

Disassembly of section .text:

0800012e <main+0x22>:
 800012e:	4b0f      	ldr	r3, [pc, #60]	@ (800016c <main+0x60>)
 8000130:	480f      	ldr	r0, [pc, #60]	@ (8000170 <main+0x64>)
 8000132:	699a      	ldr	r2, [r3, #24]
 8000134:	a902      	add	r1, sp, #8
 8000136:	f042 0210 	orr.w	r2, r2, #16
 800013a:	619a      	str	r2, [r3, #24]
 800013c:	699b      	ldr	r3, [r3, #24]
 800013e:	f003 0310 	and.w	r3, r3, #16
 8000142:	9301      	str	r3, [sp, #4]
 8000144:	9b01      	ldr	r3, [sp, #4]
```

干活的几条咱们挨个对上。`ldr r3, [pc, #60]` 从字面量池里装进的是 0x40021000，RCC 的门牌，`ldr r0` 装的是 0x40011000，GPIOC 的门牌，两个地址后文都要用。`ldr r2, [r3, #24]` 读出来的是 APB2ENR，偏移的 24 也就是 0x18，跟咱们上一段对过的门牌正好对上。`orr.w r2, r2, #16` 把第 4 位举了起来，`str r2, [r3, #24]` 又写了回去，SET_BIT 的两半在这儿齐了。接下来的 `ldr r3, [r3, #24]` 把刚写进去的值又读了一遍，`and.w` 跟 16 做了相与，`str` 存到栈上的临时变量再 `ldr` 读出来，这几条就是 READ_BIT 的展开，编译器不敢省掉 volatile 的访问，一存一读全都照办了。中间夹着的 `add r1, sp, #8` 是给后面的 HAL_GPIO_Init 备参数的，跟开门的事无关。

宏宁可多花这么几次访存，也要把开门的动作跟后面的外设访问隔开，这个顺序咱们接着用真固件的 trace 验。

## 真固件的两窗 trace，开门跟在回读后面

`--trace-mmio` 的环形缓冲只留最近 256 笔，咱们分两窗截取。头一窗咱们跑到 700 步，把开门的几笔看清楚：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 700 --trace-mmio 2>&1 | grep "0x400[12]"
[RD] 0x20004F78 = 0x40021000 (W) OK FlatMemory
[RD] 0x0800016C = 0x40021000 (W) OK FlatMemory
[RD] 0x08000170 = 0x40011000 (W) OK FlatMemory
[RD] 0x40021018 = 0x00000000 (W) OK RCC
[WR] 0x40021018 = 0x00000010 (W) OK RCC
[RD] 0x40021018 = 0x00000010 (W) OK RCC
[RD] 0x08000594 = 0x40021000 (W) OK FlatMemory
```

中间的三笔咱们挨个念。头一笔读的是 APB2ENR，报出来的是 0x00000000，复位之后所有的门都关着，手册写的复位值在这窗口里现了原形。写进去的是 0x00000010，举起的正是 IOPCEN 位，GPIOC 的门开了。回读到了 0x00000010，宏垫的那段延时到了位。之后才轮到 GPIOC 自己的访问，咱们换一窗，跑到 760 步了再看：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 760 --trace-mmio 2>&1 | grep "0x400[12]"
[RD] 0x40011004 = 0x44444444 (W) OK GPIOC
[WR] 0x40011004 = 0x44244444 (W) OK GPIOC
[RD] 0x08000170 = 0x40011000 (W) OK FlatMemory
[WR] 0x40011010 = 0x00002000 (W) OK GPIOC
```

这一窗里 GPIOC 的 CRH 被读改写了一遍，第 13 脚住的正是 CRH 管的高半组，0x44444444 里第 13 脚的四个位配成了推挽输出 2 MHz。最后的 BSRR 吃进了 0x2000，把 PC13 置了位，0x40011010 咱们是认得的，它的偏移 0x10 正是 BSRR 的门口，黄金模板那一章的 HAL_GPIO_WritePin 写的就是它。

咱们把两窗连起来看，门开在了前头，敲门跟在了后头，真固件的顺序跟宏的写法严丝合缝。

## 没开门去敲门，会怎么样

咱们要是没开门就去敲门呢？读的那一半，手册已经给了，就是开头 APB2ENR 的注：时钟不活跃的话，外设的寄存器咱们可能读不到，读回来的也就永远是 0x0。写的那一半手册没有明说，咱们按读不到自己推：读回来的都不是刚写进去的值，写进去的自然也就白写了。环境篇的代码走读一篇提过，新手点灯失败里最高频的原因之一正是它，代码您全写对了，寄存器偏偏不响应。咱们在模拟器里把整件事亲手摆一遍，程序咱们存成了 rccgate.s，实验咱们分三步走，复位后咱们读一遍 APB2ENR，时钟没开的时候写一笔 ODR 读回来，开完了门再写一笔读回来：

```asm
Reset_Handler:
    ldr  r0, =0x40021018    /* RCC_APB2ENR */
    ldr  r1, [r0]           /* r1 = APB2ENR as the chip wakes up */
    ldr  r2, =0x4001100C    /* GPIOC ODR */
    movs r3, #1
    lsls r3, #13            /* r3 = 0x2000, PC13 mask */
    str  r3, [r2]           /* write ODR with the clock still off */
    ldr  r4, [r2]           /* r4 = what ODR says afterwards */
    movs r5, #1
    lsls r5, #4             /* r5 = 0x10, IOPCEN bit */
    str  r5, [r0]           /* APB2ENR <- 0x10: open GPIOC's clock */
    ldr  r6, [r0]           /* r6 = APB2ENR read back */
    str  r3, [r2]           /* write ODR again, clock now on */
    ldr  r7, [r2]           /* r7 = ODR read back */
park:
    b    park
```

编译的活照旧，咱们跑十三步收了快照，WR 的几笔也顺手捞出来：

```console
$ /home/charliechen/micro-forge/build/micro-forge run rccgate.elf \
    --max-steps 13 --snapshot-json rccgate_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → rccgate_snap.json
$ jq '.cpu.regs | {r1, r4, r6, r7}' rccgate_snap.json
{
  "r1": "0x00000000",
  "r4": "0x00002000",
  "r6": "0x00000010",
  "r7": "0x00002000"
}
$ /home/charliechen/micro-forge/build/micro-forge run rccgate.elf \
    --max-steps 13 --trace-mmio 2>&1 | grep "^\[WR\]"
[WR] 0x4001100C = 0x00002000 (W) OK GPIOC
[WR] 0x40021018 = 0x00000010 (W) OK RCC
[WR] 0x4001100C = 0x00002000 (W) OK GPIOC
```

结果咱们分三层说。头一层看模拟器建模到了哪：APB2ENR 自己是全的，r1 读出来的是 0x00000000，复位后所有的门都关着这件事它如实报了。写进去的是 0x10，回读到的也是 0x10，r6 对上了，使能位咱们确认是存得住的。

第二层咱们看它没建模到哪。r4 读到的是 0x00002000，开门的指令明明排在后面，可这笔没开门的 ODR 写居然落了地，读回的照样有值。开完了门再写，r7 读到的还是同一个数，一前一后的两笔毫无分别。笔者翻了模拟器的源码，现象跟代码对得上：GPIO 的 write 函数里压根没有时钟这一问，写进来就收下了。所以时钟没开写入白写的现象，在 micro-forge 里是复现不出来的，这是它的一层边界，咱们往仪器册子记一行：外设的时钟门控未建模。

第三层咱们看真芯片上是什么样：门没开的话寄存器没了电，写进去的就是白写，读也读不到刚写的值。这一层咱们没有真板记录，按课程的约定明说，它是 RM0008 的口径加环境篇转述的前人经验，板上的验证归真板那一层，等咱们把板子接起来亲手补上：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们用调试器读寄存器的读数来判）。
要观察什么：咱们不开 APB2ENR 的 IOPCEN 位，直接写一笔 GPIOC 的 ODR 再读回来，看看读数跟写进去的值对不对得上。
预期现象：咱们按手册的口径推，没开门时读回来的应当是 0x0，写进去的值存不住，跟模拟器里 r4 那样有值的样子两样。
手册依据：RM0008 的 3.1 节写下复位后外设时钟全关，7.3.7 节的注写明时钟不活跃时寄存器读回来的值永远是 0x0。
记录：待填的模板，咱们还没在开发板上验证过。
:::

三层合起来咱们就看清了：手册把门写在纸上，HAL 的宏开门带着回读，真芯片上没开门的写就是白写。咱们这一章从流水线一路追到 ODR 的 store，追到真芯片上其实还差这道前置手续，APB2ENR 的第 4 位不举起来，桥后面的寄存器就不收货。黄金模板那句上电再说话的门道，咱们对着地址看过了，说的就是它。

## 合上文档，全章自检一下

咱们合上文档、不查资料，各自把下面的问题答一遍：

- 三个口各管哪片地址？咱们拿 0x08000008 和 0x08000014 问一句，取指的身份走哪条道，取数的身份又走哪条道？
- I-Code 走不走矩阵的路？DMA 再忙的时候，抢得走取指的路吗？
- APB1 的限速牌写的是多少？模板的 64 MHz 主频下 APB1 实际跑的是多少？分频的档位为什么要留出余量？
- 真芯片上给 APB 的寄存器来一笔 16 位写，桥会把它变成什么？模拟器里同一笔写是什么下场？
- 一条 str 从取指到 ODR 的锁存，咱们按顺序数得出几站？写缓冲让哪两件事分了家？
- APB2ENR 的哪一位开 GPIOC 的门？HAL 的宏写完使能为什么还要回读一次？模拟器里没开门的写为什么也落了地？

然后咱们动三次手。头一件的活最轻，把 tour.s 里 GPIOC 的门牌换成 GPIOD 的 0x40011400 重跑 trace，模拟器的名单里没有 GPIOD，看它报什么。第二件的活，把 odr.s 里 str 的偏移从 #12 改成 #16，在纸上算好新的门牌再跑，咱们对一遍 trace 里 WR 的地址和收货人，0x10 这个偏移在 C 语言的硬件侧面那一章的寄存器表里列着，咱们还拿 offsetof 的程序真跑核对过。第三件的活，把 rccgate.s 里开门的 0x10 换成 0x0，等于开门的动作压根没发生，咱们重跑对一遍 r4 和 r7，两个还是一样的 0x2000，模拟器拦不住没开门的写入，这个现象咱们亲手再验一遍。哪一问答不上来的话，咱们就翻回上面相应的页再读一遍，问题按页的顺序排下来，[两座桥与挂载表那一页](./03-bridges-and-mount-table)的份量最重，占了两问。

::: tip 三层验证
- 🖥 电脑：odr、tour、rccgate、strh 四个固件的汇编、链接、反汇编，黄金模板 main 的展开，咱们全在开发电脑上真跑，贴的是真输出。
- 🔬 模拟器：本章主验证层。tour 的敲门、odr 的全程八笔、strh 的拒收、真固件开门的两窗、rccgate 没开门也落地的写入、时钟树快照，咱们全在 micro-forge 里真跑，快照即证据。矩阵、桥、时钟门控三样它没建模，咱们也真跑认下了边界。
- 🔌 真板：时钟没开写入白写的那一下、半字写被桥加倍成整字的那一下，还有 I-Code 与 System 真正的并行，等咱们把板子接上亲手看。
:::

---

内存系统的第二篇到这儿收工了。地图上一篇摊过了，这一篇咱们把总线从头到尾走了一遍：内核侧的三个口、中间的一座矩阵、通往 APB 的两座桥，一条 store 从译码站走到 GPIOC 的 ODR，每一站咱们都真跑对过，时钟那道前置手续也验明白了，连着模拟器不拦它的边界一起验明白的。下一篇咱们看 Flash 和 SRAM 各自的脾气，Flash 的页和写保护、64 MHz 下为什么非插两级等待不可、预取缓冲区怎么补救，流水线那一篇留下来的等待拍开销，咱们约好到[存储器物理那一章](../03-memory-physics/)里接着算，SRAM 的字节访问和 volatile 在这里的必要性，也都在那儿等着咱们。咱们下一篇见。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx advanced Arm-based 32-bit MCUs Reference Manual"
    publisher="ST"
    year="2021"
    chapter="3.1 System architecture"
    quotes="After each device reset, all peripheral clocks are disabled (except for the SRAM and FLITF). || Before using a peripheral you have to enable its clock in the RCC_AHBENR, RCC_APB2ENR or RCC_APB1ENR register."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx advanced Arm-based 32-bit MCUs Reference Manual"
    publisher="ST"
    year="2021"
    chapter="7.3.7 RCC_APB2ENR"
    quotes="Bit 4 IOPCEN: IO port C clock enable || When the peripheral clock is not active, the peripheral register values may not be readable by software and the returned value is always 0x0."
  />
</ReferenceCard>
