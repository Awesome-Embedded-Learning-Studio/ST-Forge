---
title: 两座桥与挂载表：APB1 慢半拍，是桥立下的限速
description: AHB 到 APB 的两座桥怎么限速、桥后面住了哪些外设、复位值各是多少，以及 16 位写为什么会被桥加倍成 32 位。
chapter: 3
order: 3
tags:
  - blue-pill
  - memory
difficulty: intermediate
---

# 两座桥与挂载表：APB1 慢半拍，是桥立下的限速

从设备名单的最后一位是 AHB 到 APB 的桥，APB 的外设全都排在它后面，这句话咱们在[上一页](./02-matrix)就认下了。所以这一页咱们把剩下的这段路走完，走到桥上咱们认两件事，一件是桥给 APB 立的限速，另一件是桥后面住了哪些住户。住户咱们不背手册，咱们拿模拟器一家一家敲门问，问回来的结果再跟手册对成一张挂载表。走完了咱们还要动手验一件事，手册注释里写了桥对窄访问的处理，咱们看看半字的写到了桥上会变成什么。

## 两座桥，干线上立起的限速牌

矩阵把从设备都接上了之后，还有一段路咱们没走。APB 是比 AHB 慢的支路总线，在 AMBA 规范里它专门给不太赶时间的外备用，ST 在 F103 里配了两座 AHB 到 APB 的桥，咱们走的下一段路就是它们。RM0008 的系统架构一节把话说得很干脆，两座桥提供 AHB 与两条 APB 总线之间的全同步连接，APB1 的限速是 36 MHz，APB2 的待遇是全速跟随，最高的档位跟着器件走，F103 的顶格是 72 MHz<RefLink id="1" preview="RM0008 Rev 21, 3.1 节 System architecture，AHB/APB bridges" />。咱们把路的样子画成图，两块限速牌各自立在支路的口上：

```mermaid
flowchart LR
    AHB["AHB 干线<br/>HCLK"]
    BR1["1 号桥<br/>AHB 到 APB1"]
    BR2["2 号桥<br/>AHB 到 APB2"]
    APB1["APB1 支路<br/>上限 36 MHz<br/>TIM2、USART2、I2C…"]
    APB2["APB2 支路<br/>全速跟随<br/>GPIO、USART1、ADC…"]
    AHB --- BR1
    AHB --- BR2
    BR1 --> APB1
    BR2 --> APB2
```

限速的前一半咱们搭黄金模板固件的时候就见过了：时钟配出来 APB1 分到 32 MHz，离 36 MHz 的上限留了余量。后一半咱们现在补上，慢半拍跟 GPIO 怎么配置没有关系，APB 的支路本来就是给慢外设铺的，干线和支路中间接的桥，就是立在支路口上的那块限速牌。往后您看一个外设挂在 APB1 还是 APB2，其实就是在看它接的是哪条支路、归哪块牌子管，这个归属咱们马上拿住户的名字对出来。

## 拿真跑的数，对一遍时钟

限速牌咱们说归说，个数咱们再拿模板固件对一遍。咱们让模拟器跑两千步之后收一份快照，让快照替咱们把时钟树报出来：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 2000 --snapshot-json gt2k.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → gt2k.json
$ jq '.clock' gt2k.json
{
  "sysclk": 64000000,
  "hclk": 64000000,
  "apb1": 32000000,
  "apb2": 64000000
}
```

四个数咱们挨个念。主频报的是 64 MHz，AHB 干线的 HCLK 也是 64，APB1 分到的是 32，顶在 36 的限速牌下面留了余量，APB2 跟着干线跑满了 64。您要是听过 72 这个数，那它是配上外部晶振 HSE 之后才有的满配故事，正题咱们留给时钟那一章讲，咱们这里认的是模板的 64 口径，这个数咱们别把它混进来。

## 桥后面的住户，一家一家敲出来

敲门的程序咱们起名 tour.s，它把这一路上要打交道的九个门牌各读了一词。重名的事咱们说在头里，编程模型那一篇的 tour.s 演的是十九步的单步表，本页的 tour.s 干的是新活。源码咱们贴在下面：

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
    ldr  r0, =0x40000000    /* TIM2 CR1, APB1 */
    ldr  r1, =0x40010000    /* AFIO EVCR, APB2 */
    ldr  r2, =0x40010400    /* EXTI IMR, APB2 */
    ldr  r3, =0x40010800    /* GPIOA CRL, APB2 */
    ldr  r4, =0x40010C00    /* GPIOB CRL, APB2 */
    ldr  r5, =0x40011000    /* GPIOC CRL, APB2 */
    ldr  r6, =0x40013800    /* USART1 SR, APB2 */
    ldr  r7, =0x40021000    /* RCC CR, AHB */
    ldr  r8, =0x40022000    /* FLASH ACR, AHB */
    ldr  r9, [r0]           /* r9 is scratch, bases stay intact */
    ldr  r9, [r1]
    ldr  r9, [r2]
    ldr  r9, [r3]
    ldr  r9, [r4]
    ldr  r9, [r5]
    ldr  r9, [r6]
    ldr  r9, [r7]
    ldr  r9, [r8]
park:
    b    park
```

这个程序咱们差点交了一版错的。笔者头一版把门牌和读回来的货装进了同一排寄存器，第二个读回来的值把还没用到的门牌冲掉了，程序当场进了异常，快照里的 sp 都换了地方。改法咱们只用一行，把收货的活统一挪进同一个草稿寄存器 r9，基址咱们从头到尾保持原样。这样的错值得留着说一句，它跟汇编那一篇调用约定一节的教训是同一味，寄存器是共用的，谁的值都不能想当然地保得住。

咱们跑十八步，让 --trace-mmio 把总线上每一笔读写都报给咱们看，取指和字面量那些行咱们滤掉了，只留敲门的九笔：

```console
$ /home/charliechen/micro-forge/build/micro-forge run tour.elf \
    --max-steps 18 --trace-mmio 2>&1 | grep "^\[RD\] 0x400"
[RD] 0x40000000 = 0x00000000 (W) OK TIM
[RD] 0x40010000 = 0x00000000 (W) OK AFIO
[RD] 0x40010400 = 0x00000000 (W) OK EXTI
[RD] 0x40010800 = 0x44444444 (W) OK GPIOA
[RD] 0x40010C00 = 0x44444444 (W) OK GPIOB
[RD] 0x40011000 = 0x44444444 (W) OK GPIOC
[RD] 0x40013800 = 0x000000C0 (W) OK USART
[RD] 0x40021000 = 0x00000083 (W) OK RCC
[RD] 0x40022000 = 0x00000030 (W) OK FLASH
```

九笔访问笔笔都收到了回音，OK 后面的名字就是总线认出来的住户。咱们把结果连同 RM0008 的归属抄成挂载表，两位新住户咱们顺带报个身份，AFIO 管引脚的复用选择，EXTI 管的是咱们接按键要用的外部中断线<RefLink id="3" preview="RM0008 Rev 21, 3.3 节存储器映射，Table 3：APB1 与 APB2 的外设门牌" />：

| 住户 | 门牌 | 挂在哪条总线 | 复位值 |
| --- | --- | --- | --- |
| TIM2 | 0x40000000 | APB1 | 0x00000000 |
| AFIO | 0x40010000 | APB2 | 0x00000000 |
| EXTI | 0x40010400 | APB2 | 0x00000000 |
| GPIOA | 0x40010800 | APB2 | 0x44444444 |
| GPIOB | 0x40010C00 | APB2 | 0x44444444 |
| GPIOC | 0x40011000 | APB2 | 0x44444444 |
| USART1 | 0x40013800 | APB2 | 0x000000C0 |
| RCC | 0x40021000 | AHB | 0x00000083 |
| Flash 接口 | 0x40022000 | AHB | 0x00000030 |

复位值也值得咱们认两眼。三个 GPIO 的 CRL 都是 0x44444444，手册的寄存器描述里给 CRL 写死的复位值就是这个数<RefLink id="4" preview="RM0008 Rev 21, 9.2.1 节 GPIOx_CRL：Reset value 0x4444 4444" />。GPIO 的配置寄存器分着两本，0 到 7 号脚的四个位排在 CRL，8 到 15 号脚的排在 CRH，每根脚占的四个位里咱们看到的都是 0x4，手册给这个组合标的名字是输入浮空，也是寄存器的复位状态，上电的 GPIO 全是这么一副与世无争的模样。RCC 的 0x83 咱们分成两截看，低两位报的是 HSI 开着加就绪，高处的 0x80 是出厂修正位 HSITRIM 的默认值 16 占着位 7:3，上电默认 8 MHz 这件事咱们读黄金模板的时候认过了。USART1 的 0xC0 是发送空和发送完成两个标志，手册给状态寄存器写的复位值 0x00C0 对的就是它们，串口的配置还没动过，它就报了个空<RefLink id="5" preview="RM0008 Rev 21, 27.6.1 节 USART_SR：Reset value 0x00C0，TXE 与 TC 置位" />。

真芯片上的挂载表还要长一截。APB1 上排着的还有 USART2、I2C、SPI2、CAN 和一串定时器，APB2 上的名单里还有 ADC、TIM1、SPI1，模拟器挂的是课程用得上的子集，挂的位置跟 RM0008 的门牌一个不差。表外的也有几位要常打交道的，DMA 的门牌 0x40020000 在 AHB 段上，上一页咱们认过它的座位，SysTick 与 NVIC 住的是 0xE0000000 起的私有外设总线区，内存映射那一篇的地图上标过，它们不在两座桥的名单里，所以也就不进本表了。

## 窄的写到了桥上，会被加倍

桥还有一条写在注释里的行为，咱们拿实验对一遍。RM0008 系统架构一节的注释写着，对 APB 寄存器做 16 位或 8 位的访问时，访问会被变成 32 位的，桥把窄数据加倍去喂 32 位的向量<RefLink id="2" preview="RM0008 Rev 21, 3.1 节 Note：16- or 8-bit access is transformed into a 32-bit access" />。咱们验它。下一页咱们要逐站跟一条写 ODR 的整字程序，它的骨架在这儿提前借来，主角咱们换成一笔半字写，往 GPIOC 的 ODR 写 0x2000，源码咱们存成 strh.s：

```asm
Reset_Handler:
    ldr  r1, =0x4001100C    /* GPIOC ODR */
    movs r2, #1
    lsls r2, #13            /* r2 = 0x2000 */
    strh r2, [r1]           /* 16-bit store to a peripheral register */

    .thumb_func
HardFault_Park:
    b    HardFault_Park
```

向量表这回咱们多填了几项，异常进来好有地方停。真跑的结果：

```console
$ /home/charliechen/micro-forge/build/micro-forge run strh.elf \
    --max-steps 8 --snapshot-json strh_snap.json
[ERROR][fault] PC=0x08000046 opcode=0x800A kind=DataAccessFault
[micro-forge] state=Running stop=MaxSteps
[fault] kind=DataAccessFault pc=0x08000046 lr=0xFFFFFFFF sp=0x20005000
       insn=0x800A (16-bit)
       access=0x4001100C (halfword)
       bus_error=Unaligned
$ jq '.cpu.mode' strh_snap.json
"handler"
```

模拟器把这笔半字写直接拒收了，报的错是 DataAccessFault（数据访问异常），bus_error 报的是 Unaligned，CPU 进了 Handler 模式停在异常处理里。真芯片上按注释的说法，事情走的是另一条路，0x2000 的半字会被桥加倍成 0x20002000 写满整个 ODR，第 13 位和第 29 位一起亮了。其实两边谁都没撒谎。模拟器如实交代了自己没建模桥的加倍变换，它给外设的入口立了一条只收整字的限制，窄的访存一律拒收。注释倒给咱们提了个醒，APB 上的寄存器要按整字写，窄的写会被加倍糊满整字，邻位也跟着遭了殃。咱们往仪器册子（咱们给模拟器记短处的本子，模拟器做不到的事咱们每认出一条就往上面记一行，章末收尾的三层验证要拿它汇总着对）记两行，一行是桥的加倍变换模拟器没有，另一行是窄的访存在它那里就成了硬错。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，靠调试器看 ODR 收到的值）。
要观察什么：咱们跑同一份 strh.s，看真芯片上这笔半字写落地之后 ODR 读回来是多少。
预期现象：咱们按手册注释推，读回来的 ODR 咱们应当看到 0x20002000，因为桥把 0x2000 加倍写满了整字，第 13 位和第 29 位也就一起亮了。
手册依据：RM0008 Rev 21 的 3.1 节系统架构里的 Note，里面写的就是咱们要验的问题，咱们读到 16 位或 8 位访问会被变换成 32 位访问，所以桥把窄数据加倍去喂 32 位的向量。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 挂载表认齐了，接下来让一笔写走完全程

路认到这儿就全了。内核的三个口出了内核，I-Code 咱们看它直通 Flash，System 口和 DMA 上的是矩阵，矩阵把 AHB 的从设备都接上，APB 的外设再排在两座桥后面。可是这整条路咱们还只是分段看过，一笔写咱们要从取指走到锁存，中间每一站到底怎么走，咱们还想知道指令流和数据流在哪儿分岔，这些是[下一页](./04-journey-of-a-store)的正题，咱们请一条 store 当主角，咱们跟着它把旅程从头到尾走一遍。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.1 System architecture, AHB/APB bridges"
    quotes="The two AHB/APB bridges provide full synchronous connections between the AHB and the 2 APB buses || APB1 is limited to 36 MHz, APB2 operates at full speed (up to 72 MHz depending on the device)"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.1 System architecture, Note"
    quotes="When a 16- or 8-bit access is performed on an APB register, the access is transformed into a 32-bit access: the bridge duplicates the 16- or 8-bit data to feed the 32-bit vector"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3 Memory map, Table 3"
    quotes="APB1 外设与 APB2 外设的门牌归属，TIM2、GPIOA 到 GPIOC、USART1 等住户的地址都按这张表对出来"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.2.1 GPIOx_CRL"
    quotes="Reset value: 0x4444 4444 || 01: Floating input (reset state)"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.1 Status register (USART_SR)"
    quotes="Reset value: 0x00C0"
  />
</ReferenceCard>
