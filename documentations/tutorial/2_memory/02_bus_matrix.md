---
title: 总线矩阵与挂载结构：地址是门牌，总线才是路
---

# 总线矩阵与挂载结构：地址是门牌，总线才是路

内存映射那一篇把 4GB 地图摊开了：Flash 的门牌是 0x08000000，SRAM 的门牌是 0x20000000，外设的门牌从 0x40000000 起步，位带的别名区咱们也拿公式亲手摸过了。地图认熟了，这一章咱们换个问法：一条写 ODR 的指令，它的数到底怎么从流水线一路走到 0x4001100C 的门牌底下？门牌回答的只是东西住在哪，路回答的才是怎么到。所以地图在上一篇摊过了，路也该在这一篇铺上了。

路上的两张欠条也到日子了，付清的时限都定在了这一章。编程模型那一篇讲冯诺依曼折中的时候留过话头：合同层面画的是同一张不分家的 4GB 地图，施工层面内核备了三条总线口，三条总线接到 Flash 和 SRAM 上的走法，留到了内存系统的那一篇细讲，咱们现在就摊图。黄金模板那一章也压着一张：`__HAL_RCC_GPIOC_CLK_ENABLE` 那层上电再说话的门道，说好对着地址再看一遍，兑现的日子排在了本章末尾。

仪器的交代照旧。模拟器用的还是 micro-forge，编译反汇编用的还是 arm-none-eabi 那一套，贴出来的每段输出都是真跑的。笔者的工作目录是 /tmp/p22，咱们自己跑的话路径随意换，链接脚本还是那八行的 f103.ld。本章咱们添一件新仪器：run 子命令的 `--trace-mmio` 参数，它报的是总线上每一笔读写，报的四个字段是地址、值、宽度和收货人，后面咱们要反复用它。模拟器的一层底细也得提前交代：micro-forge 的总线是扁的，一条总线挂下了所有设备，矩阵和桥两个实体在它那里是不存在的，取指和访存走的其实是同一个函数。真硬件上的路怎么并行、怎么排队，咱们拿手册对口径，模拟器负责把每笔访问的地址和落点真跑给咱们看。翻书的分工在这一章挪了重心：处理器本体三篇翻的是合同、权威指南和 TRM 三本 ARM 的书，可矩阵和桥是 ST 在内核外头盖的，ARM 的书不管这一段。第四本的 RM0008 上一篇已经到场了，F103 在地图上的落位就是它帮咱们查的，分工是课程总览那一篇认下的，这一章矩阵和桥是它的地盘，它也从帮手升作了主力，门牌表就住在它的存储器与总线架构一章。

## 内核侧的三个口：合同一张图，施工三条道

三个口的来龙去脉，编程模型那一篇其实都报过名字：I-Code 管的是取指，D-Code 管的是取数，System 管的是剩下的杂活。这一章咱们把名字落到地址上。TRM 的总线接口一章给三个口划了地盘。I-Code 是一条 32 位的 AHB-Lite 总线，AHB-Lite 是 AMBA 家里 AHB 协议的简化版，后面矩阵说的多层 AHB，也是拿它搭起来的。指令和向量的取数只在代码区干活，范围是 0x00000000 到 0x1FFFFFFF 的一段，别处它是不去的。D-Code 一样是 32 位的 AHB-Lite，管的是到代码区取数据，字面量池的家正在它的地盘上。System 管的是剩下的一切，从 0x20000000 到 0xDFFFFFFF 的地带，再加上 0xE0100000 往上的地段，SRAM、外设、外部空间走的都是它，拉的有指令也有数据。同一个口里还排了次序，TRM 写的是数据访问排头一个、取指第二、调试垫底。

咱们把分工抄成一张表，后面的旅程要拿它对个数：

| 口 | 地盘 | 拉什么货 |
| --- | --- | --- |
| I-Code | 0x00000000 到 0x1FFFFFFF | 取指和取向量，按 32 位的词取指，不拉数据 |
| D-Code | 0x00000000 到 0x1FFFFFFF | 到代码区取数，字面量池走它 |
| System | 0x20000000 到 0xDFFFFFFF，0xE0100000 往上 | SRAM、外设、外部空间的指令和数据，位带翻译也在这 |

表里藏着分道的机关：同一段地址，取指的流量和取数的流量各走各的道，分道看的是访问的身份。咱们到旅程一节拿真跑的 trace 亲眼验这个机关：取指的例证是头一笔 0x08000008，取数的例证是第二笔 0x08000014，两笔住的都是代码区，走的道却分了家。内存映射那一篇认过的位带别名区，铺在 0x22000000 和 0x42000000 起的两段，翻译的活也是 System 口干的，TRM 把位带访问的控制逻辑记在了 System 接口的名下。

取指的路咱们在流水线那一篇还认过一笔旧话：预取单元肚子里有一条三词深的队列，把指令源源不断地送进流水线。TRM 的取指单元一节给它的口径是 I-Code 上的取指全是词宽的，一个 4 字节的词装得下两条 16 位的指令，所以 16 位程序里代码总线有闲的时候，就是队列装满了不再取了。编程模型那一篇的单步表里，咱们看着 PC 一步 2 字节地走，供给它的却是按词来的取指，个中的换算到旅程里咱们再对着 trace 数一遍。

## 矩阵：取指不排队，数据才要排

三个口出了内核，接下来连的是谁呢？咱们把 RM0008 的系统架构一节请出来，它把话说得很直白：低、中、高和超大容量器件的主系统，是四位主人和四位从设备搭起来的，中间用多层 AHB 总线连了起来。主人的名单是内核的 D-Code 和 System 两条口，再加上 GP-DMA1 和 GP-DMA2 的席位，GP 说的是 general purpose，通用 DMA 的意思。从设备的名单是内部 SRAM、内部 Flash、FSMC，还有 AHB 到 APB 的桥，全部 APB 外设都接在了桥后面。

名单咱们得逐位对到自己这颗芯片上。咱们这块 C8T6 是中等容量，名单里的 GP-DMA1 落到这颗芯片上，就是数据手册写明的 DMA1 七条通道，GP-DMA2 是大容量才带的配置，所以这颗芯片的矩阵上少了一位主人，坐着的只剩 D-Code、System 和 DMA1 三位。从设备里的 FSMC 是外部存储控制器，它的脾气跟 DMA2 一样，也是大容量才加进来的从设备，到了大容量也只有 100 脚和 144 脚的封装引得出它的腿，咱们这颗中等容量的 C8T6 压根就没带它，咱们在名单里认个脸熟就行。

主人的名单上咱们找不到 I-Code 的名字，这可不是手册漏写了。RM0008 给 I-Code 的说法是把它连到 Flash 的指令接口上，预取就在直连的线上干，它是根本不进矩阵的。取指要是断了供，流水线就得停了工等它，这正是流水线那一篇认过的停顿，F103 的修法是干脆绕开排队：I-Code 从内核直通到了 Flash 接口，不过矩阵、不排班，取指就永远不必跟 DMA 抢道了，DMA 再忙也抢不走取指的路。代价也摆在了那儿，直通道够得着的只有 Flash，从 SRAM 里跑代码的取指就得挤 System 的道了。把函数搬进 RAM 执行的实验咱们排到了链接与运行时那一章，到时候再看它慢了多少。

矩阵自己的脾气，RM0008 记了一句：仲裁用的是轮转算法，一圈一轮地换，谁也没有特殊的位置。这正是矩阵存在的理由：多个主设备共享的是同一批从设备，上了道的占道、没上道的等着，得有个公认的排法。排队的事咱们现在还看不见，因为眼下矩阵上干活的只有内核一位主人。等第二位主人上了班，排队才有了对象。

咱们在这儿只报个名字，第二位主人的名字就是 DMA。它在矩阵上占着独立的主设备席位，名下的通道有七条，能替 CPU 搬内存和外设之间的货，CPU 睡着的时候它也能把活干完。有一个身份值得咱们记一笔：DMA 控制器自己的寄存器组住在 0x40020000，也落在 AHB 的段上，CPU 配置它的时候它是从设备，它开工搬货的时候它又成了矩阵上的主设备，真是一身兼了两角。它的主场在外设讲 DMA 的那一章，咱们这一章只认它在矩阵上的座位。

还有一位住户咱们得单独看一眼，它的名字是 RCC。它的门牌 0x40021000 落在 AHB 段，APB1 的窗口（0x40000000 到 0x4000FFFF）里望不见它，APB2 的窗口（0x40010000 往后一段）里也没有它。管分时钟的总开关要是自己躲在桥后面，连开个门都得排在人家的后面，ST 把它放在了高速干线上。这话听着的意思像设计意图，咱们能拿门牌对出来的事实是：RCC 住的是 AHB，它的访问不过桥。

## 两座桥与挂载表：APB1 慢半拍，是桥立下的限速

矩阵连好了从设备之后，还有一段路咱们没走。AHB 到 APB 的桥就是下一段，ST 在片里配了两座。RM0008 写得倒是干脆：两座桥提供 AHB 与两条 APB 总线之间的全同步连接，APB1 的限速是 36 MHz，APB2 的待遇是全速跟随，最高的档位跟着器件走，F103 的顶格是 72 MHz。黄金模板那一章读过限速的前一半：APB1 慢了半拍，分到了 32 MHz，它的上限是 36 MHz，咱们得留余量。咱们现在补上后一半：慢半拍跟 GPIO 的配置无关，限速牌是桥立的，APB 的支路本来就是给慢外设铺的，桥就是干线和支路之间的限速牌。

咱们拿模板的固件对个数，两千步的快照把时钟树报出来：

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

四个数咱们挨个念：主频报的是 64 MHz，AHB 干线的 HCLK 也是 64，APB1 分到的是 32，顶在 36 的限速牌下面留了余量，APB2 跟着干线跑满了 64。72 那个数是配外部晶振 HSE 之后的满配故事，时钟那一章的正题，咱们这里认的是模板的 64 口径，咱们别把它混进来。

桥后面住了谁，咱们不背手册，住户的名字拿模拟器一家家问出来。敲门的程序咱们起名 tour.s。重名的事咱们说在头里：编程模型那一篇的 tour.s 咱们也见过，它演的是十九步的单步表，本篇的 tour.s 干的是新活，把课程这一路上要打交道的九个门牌各读了一词，源码咱们贴在下面：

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

敲门的程序咱们差点交了一版错的。笔者头一版把门牌和读回来的货装进了同一排寄存器，第二个读回来的值把还没用到的门牌冲掉了，程序当场进了异常，快照里的 sp 都换了地方。改法只用了一行：收货的活统一挪进了同一个草稿寄存器 r9，基址从头到尾都是原样的。这样的蠢错倒值得留着说一句，它跟汇编那一篇里调用约定一节的教训是同一味：寄存器是共用的，谁的值都不能想当然地保得住。

真跑的 trace 如下，取指和字面量那些行咱们滤掉了，只留敲门的九笔：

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

九笔访问咱们笔笔都收到了回音，OK 后面的名字就是总线认出来的住户。咱们把结果连同 RM0008 的归属抄成挂载表，两位新住户咱们顺带报个身份：AFIO 管引脚的复用选择，EXTI 管的是外部中断线。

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

复位值也值得咱们认两眼。三个 GPIO 的 CRL 都是 0x44444444，GPIO 的配置寄存器分着两本，0 到 7 号脚的四个位排在 CRL，8 到 15 号脚的排在 CRH，每根脚占的四个位里排的都是 0x4，输入浮空的样子，上电的 GPIO 全是这么一副与世无争的模样。RCC 的 0x83 咱们分成两截看，低两位报的是 HSI 开着加就绪，高处的 0x80 是出厂修正位 HSITRIM 的默认值 16 占着位 7:3，上电默认 8 MHz 的事黄金模板那一章认过了。USART 的 0xC0 是发送空和发送完成两个标志，串口的配置还没动过，它就报了个空。真芯片上的挂载表还要长一截：APB1 上排着的还有 USART2、I2C、SPI2、CAN 和一串定时器，APB2 上的名单里还有 ADC、TIM1、SPI1，模拟器挂的是课程用得上的子集，挂的位置跟 RM0008 的门牌一个不差。表里的九户，后面各章用到了谁，谁就在这儿等着咱们。表外也有几位要常打交道的：DMA 的门牌 0x40020000 正文前头报过，SysTick 与 NVIC 住的是 0xE0000000 起的 PPB 区，内存映射那一篇的地图上标过，它们不在两座桥的名单里，也就不进本表了。

桥还有一条写在注释里的行为，咱们拿实验对上了。RM0008 的系统架构一节有一条注释：对 APB 寄存器做 16 位或 8 位的访问时，访问会被变成 32 位的，桥把窄数据加倍去喂 32 位的向量。咱们验它。后面旅程一节咱们还要逐站跟一条写 ODR 的整字程序，它的骨架在这儿提前借来，主角换成了一笔半字写，源码存成了 strh.s：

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

模拟器把这笔半字写直接拒收了，报的错是 DataAccessFault，bus_error 报的是 Unaligned，CPU 进了 Handler 模式停在异常处理里。真芯片上按注释的说法，事情走的是另一条路：0x2000 的半字会被桥加倍成 0x20002000 写满整个 ODR，第 13 位和第 29 位一起亮了。其实两边谁都没撒谎。模拟器如实交代了自己没建模桥的加倍变换，它给外设的入口立了一条只收整字的限制，窄的访存一律拒收。注释倒给咱们提了个醒：APB 上的寄存器要按整字写，窄的写会被加倍糊满整字，邻位也跟着遭了殃。咱们往仪器册子记两行：桥的加倍变换模拟器没有，窄的访存在它那里就成了硬错。

## 一条 store 的完整旅程：指令流和数据流在哪儿分岔

路认全了，咱们请主角出场。一段六行的汇编，把一条 store 从取指到锁存的整条路走完，源码咱们存在 odr.s：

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
    ldr  r1, =0x40011000    /* GPIOC base, via literal pool */
    movs r2, #1
    lsls r2, #13            /* r2 = 0x2000, PC13 mask */
    str  r2, [r1, #12]      /* ODR <- 0x2000: the store we follow */
    ldr  r3, [r1, #12]      /* read it back */
park:
    b    park
```

布置咱们一行行看。头一条 ldr 把 GPIOC 的基址从字面量池装进 r1，movs 加 lsls 把 PC13 的掩码 0x2000 装进 r2，真正的主角是第四条 `str r2, [r1, #12]`，基址加的是立即数偏移，寻址的花样是汇编那一篇认过的，偏移 12 也不是随手挑的：C 语言的硬件侧面那一章手算过 GPIO_TypeDef 的成员位置，ODR 的偏移正是 0x0C。末尾的一条 ldr 把 ODR 读回来，留着做验收用的。编译链接的活照旧，反汇编咱们贴出来：

```console
$ cd /tmp/p22
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o odr.o odr.s
$ arm-none-eabi-ld -T f103.ld -o odr.elf odr.o
$ arm-none-eabi-objdump -d odr.elf

odr.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	4902      	ldr	r1, [pc, #8]	@ (8000014 <park+0x2>)
 800000a:	2201      	movs	r2, #1
 800000c:	0352      	lsls	r2, r2, #13
 800000e:	60ca      	str	r2, [r1, #12]
 8000010:	68cb      	ldr	r3, [r1, #12]

08000012 <park>:
 8000012:	e7fe      	b.n	8000012 <park>
 8000014:	40011000 	.word	0x40011000
```

然后就轮到新仪器上场了，咱们让它跑五步，总线的每一笔都报出来：

```console
$ /home/charliechen/micro-forge/build/micro-forge run odr.elf \
    --max-steps 5 --trace-mmio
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

八笔访问咱们一笔一笔走。头一笔报的是取指，0x08000008 的半个词 0x4902 被取了回来，那是第一条 ldr 的编码。真硬件上的取指是按词走的，TRM 写的 I-Code 取指全是词宽，一个词装得下两条 16 位的指令，流水线那一篇的三词队列垫在后面。模拟器的实现是一次取半个字，trace 里标着 (H) 的取指行就是它的手笔，咱们往仪器册子记一行。个中的换算咱们当面数出来：0x08000008 和 0x0800000A 的两条编码，真硬件上一笔 0x08000008 的词取指就都装下了，模拟器把它分成了两笔 (H)。地址在代码区，拉的是指令，所以真硬件上这笔访问走 I-Code。

第二笔就有意思了：`[RD] 0x08000014 = 0x40011000`。咱们看地址还在代码区，身份却换成了取数，字面量池的家就安在 0x08000014，第一条 ldr 要的 GPIOC 基址存在了那儿。地址没变、身份变了，车道也就换了，真硬件上这笔读走的是 D-Code。头两条指令的访问已经把 I-Code 和 D-Code 两个口都派了活，一个拉的是指令，一个拉的是常数，这就是合同一张图、施工三条道的现场。

第三笔到第五笔报的还是取指，movs、lsls、str 的编码挨个进门，末尾取的是 0x60CA，咱们的主角来了。译码站认出了它是 str，咱们看访存地址在这一拍就定了：r1 的 0x40011000 加上立即数 12，算出的目标门牌是 0x4001100C。访存地址在译码一拍算出来，流水线那一篇的工位表里写着呢。

第六笔就是主角的货出手：`[WR] 0x4001100C = 0x00002000 (W) OK GPIOC`。咱们从执行站这边看起。str 完工只用一拍的工夫，TRM 的周期表写死的，可流水线那一篇也认过它的另一面：写数的事跟下一条指令的执行同拍进行，真正接住它的是一入口的写缓冲，货进了缓冲，落地的事是后话，流水线已经翻了篇。出了写缓冲，0x4001100C 落在了外设区，是 System 口的地盘，写请求上了 AHB 干线。进了矩阵，此刻的矩阵上没有别的车，睡着的 DMA 也还没醒，仲裁当场就放行了。目标地址落在 APB2 的门牌段，矩阵把它递给了 2 号桥，桥把 AHB 的节奏转成了 APB 的节奏。旅程的最后一站，GPIOC 的 ODR 把 0x2000 锁了下来，第 13 位举起了旗。OK 后面的 GPIOC 就是总线认出来的收货人，模拟器在这一层是跟真芯片对得上的：地址到了，货到了，收货人也报了名。

第七笔讲的是本章的正题，分岔在这儿现了形。`[RD] 0x08000010 = 0x000068CB`，紧跟在 WR 后面的，是负责读回的 ldr 的取指。模拟器是串行的，一条指令做完了才轮到下一条，所以取指排在了写的后面，这是它的诚实。真硬件上的两件事能同拍：写的货还在 System 的道上跑，I-Code 的道上取指单元已经在拉 0x08000010 了。指令流和数据流从 str 这里分了岔，各上各的道，互不打扰地一路跑下去了，编程模型那一篇说的能并行的就并行，落到总线上的就是这个样子。模拟器给咱们看的是顺序，并行那一层是 TRM 说的，咱们分得清哪份证据来自哪边。

第八笔做的是验收：读回的 ldr 走了同一条路，把 ODR 的 0x2000 捞了回来。咱们拿快照对数：

```console
$ /home/charliechen/micro-forge/build/micro-forge run odr.elf \
    --max-steps 5 --snapshot-json odr_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → odr_snap.json
$ jq '.cpu | {pc, r1: .regs.r1, r2: .regs.r2, r3: .regs.r3}' odr_snap.json
{
  "pc": "0x08000012",
  "r1": "0x40011000",
  "r2": "0x00002000",
  "r3": "0x00002000"
}
$ jq '.peripherals.gpio[2]' odr_snap.json
{
  "port": "C",
  "odr": "0x00002000"
}
```

r3 装着读回的 0x2000，外设报告自己的 odr 也是 0x2000，货真的到了。旅程从 0x0800000E 的编码出发，到 0x4001100C 的锁存收尾，中间过了写缓冲、System 口、矩阵、桥，每一站咱们都有了落点。

旅程两头咱们各补一句边界。咱们整字写 ODR，图的是路途清楚，工程里的单脚操作要走的是 BSRR，免掉读改写的险，那是 GPIO 外设那一章的正题。ODR 的下一站是引脚驱动器，0x2000 真要把 PC13 的电平拉起来，还得模式配置对了，同样留给了外设那一章讲全。模拟器收到 ODR 的写会发一个引脚翻转事件，GUI 仪表盘里那个会跳的 C13 小灯就是它，咱们正文统一走命令行，知道有这么回事就行。

## 时钟使能的前置性：上了电，寄存器才肯说话

路铺到了这儿，还有一道手续咱们没验：桥后面的那些门牌，不是随时都收货的。RM0008 系统架构一节有句白纸黑字的话，咱们原样转述：复位之后外设的时钟全都关着（SRAM 和 FLITF 除外），想用外设的时候，就得在 RCC 的使能寄存器里把它的时钟开起来，三本使能名册的名字分别是 AHBENR、APB2ENR 和 APB1ENR，外设挂的是哪条总线，就去哪本名册里找它的位。转述里那个 FLITF 咱们补个底：它是手册给 Flash 接口起的名字，就是挂载表里 0x40022000 的住户，trace 里报名用的 FLASH 说的也是它。对到咱们的地图上：GPIOC 的门开在 0x40021018 的第 4 位，寄存器的名字叫 APB2ENR，位的名字是 IOPCEN。

黄金模板那一章说好的对着地址再看一遍，现在到了兑现的时候。咱们把黄金模板固件里 `__HAL_RCC_GPIOC_CLK_ENABLE()` 展开后的样子抠出来看两样，头一样是宏的源码，HAL 的头文件里就四行：

```c
#define __HAL_RCC_GPIOC_CLK_ENABLE()   do { \
                                        __IO uint32_t tmpreg; \
                                        SET_BIT(RCC->APB2ENR, RCC_APB2ENR_IOPCEN);\
                                        /* Delay after an RCC peripheral clock enabling */\
                                        tmpreg = READ_BIT(RCC->APB2ENR, RCC_APB2ENR_IOPCEN);\
                                        UNUSED(tmpreg); \
                                      } while(0U)
```

咱们看 SET_BIT 干的是读改写，READ_BIT 干的是回读，ST 自己的注释写明了回读的用途：使能之后垫了一小段延时。另一样是它在 main 里的展开：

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

干活的几条咱们挨个对上。`ldr r3, [pc, #60]` 从字面量池里装进的是 0x40021000，RCC 的门牌，`ldr r0` 装的是 0x40011000，GPIOC 的门牌，两个地址后文都要用。`ldr r2, [r3, #24]` 读出来的是 APB2ENR，偏移的 24 也就是 0x18。`orr.w r2, r2, #16` 把第 4 位举了起来，`str r2, [r3, #24]` 又写了回去，SET_BIT 的两半在这儿齐了。接下来的 `ldr r3, [r3, #24]` 把刚写进去的值又读了一遍，`and.w` 跟 16 做了相与，`str` 存到栈上的临时变量再 `ldr` 读出来，这几条就是 READ_BIT 的展开，编译器不敢省掉 volatile 的访问，一存一读全都照办了。中间夹着的 `add r1, sp, #8` 是给后面 HAL_GPIO_Init 备参数的，跟开门的事无关。宏宁可多花这么几次访存，也要把开门的动作跟后面的外设访问隔开。

这个顺序咱们拿真固件的 trace 验一遍。--trace-mmio 的环形缓冲只留最近 256 笔，咱们分两窗截取：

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

咱们看中间的三笔：头一笔读的是 APB2ENR，报出来的是 0x00000000，复位之后所有的门都关着。写进去的是 0x00000010，GPIOC 的门开了。回读到了 0x00000010，宏的延时到了位。之后才轮到 GPIOC 自己的访问，咱们换一窗看：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 760 --trace-mmio 2>&1 | grep "0x400[12]"
[RD] 0x40011004 = 0x44444444 (W) OK GPIOC
[WR] 0x40011004 = 0x44244444 (W) OK GPIOC
[RD] 0x08000170 = 0x40011000 (W) OK FlatMemory
[WR] 0x40011010 = 0x00002000 (W) OK GPIOC
```

GPIOC 的 CRH 被读改写了一遍，第 13 脚住的正是 CRH 管的高半组，0x44444444 里第 13 脚的四个位配成了推挽输出 2 MHz。最后的 BSRR 吃进了 0x2000，把 PC13 置了位，0x40011010 咱们是认得的，它的偏移 0x10 正是 BSRR 的门口，黄金模板那一章的 HAL_GPIO_WritePin 写的就是它。门开在了前头，敲门跟在了后头，真固件的顺序跟宏的写法严丝合缝。

咱们要是没开门就去敲门呢？真芯片的答案 RM0008 已经给了：门没开的话外设也没了电，写进去的也是白写。环境篇的代码走读一篇提过新手点灯失败里最高频的原因之一正是它，代码全都是对的，寄存器偏偏不响应。咱们在模拟器里把整件事亲手摆一遍，rccgate.s 的对局分三步：复位后的头一步读 APB2ENR，时钟没开的时候写一笔 ODR 读回来，开完了门再写一笔读回来：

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

编译的活照旧，咱们跑十三步收快照：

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

结果咱们分三层说真话。头一层咱们看模拟器建模到哪：APB2ENR 自己是全的，r1 读出来的是 0x00000000，复位后所有的门都关着这件事它如实报了。写进去的是 0x10，回读到的是 0x10，r6 对上了，使能位是存得住的。第二层咱们看它没建模到哪：r4 读到的是 0x00002000，开门的指令排在后面，写 ODR 居然落了地，读回的照样有值。开完了门再写，r7 读到的还是同一个数，一前一后的两笔毫无分别。翻模拟器的源码也对得上：GPIO 的 write 函数里压根没有时钟这一问，写进来就收下了。所以时钟没开写入白写的现象，在 micro-forge 里是复现不出来的，这是它的一层边界，咱们往仪器册子记一行：外设的时钟门控未建模。第三层咱们看真芯片上是什么样：门没开的话寄存器也没了电，写进去的就是白写，读也读不到刚写的值。这一层咱们没有真板记录，按课程的约定明说：它是 RM0008 的口径加环境篇转述的前人经验，板上的验证归真板那一层，等咱们把板子接起来亲手补上。

三层合起来咱们就看清了：RM0008 把门写在了手册里，HAL 的宏开门带着回读，真芯片上没开门的写就是白写。咱们这一章从流水线一路追到 ODR 的 store 旅程，到了真芯片上其实还差一道前置手续：APB2ENR 的第 4 位不举起来，桥后面的寄存器就不收货。黄金模板那一章那句上电再说话的门道，对着地址看过了，说的就是它。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题：

- 三个口各管哪片地址？咱们拿 0x08000008 和 0x08000014 问一句，取指的身份走哪条道，取数的身份又走哪条道？
- I-Code 走不走矩阵的路？DMA 再忙的时候，抢得走取指的路吗？
- APB1 的限速牌写的是多少？模板的 64 MHz 主频下 APB1 实际跑的是多少，为什么留了余量而不是顶格？
- 真芯片上给 APB 的寄存器来一笔 16 位写，桥会把它变成什么？模拟器里同一笔写是什么下场？
- 一条 str 从取指到 ODR 的锁存，咱们按顺序数得出几站？写缓冲让哪两件事分了家？
- APB2ENR 的哪一位开 GPIOC 的门？HAL 的宏写完使能为什么还要回读一次？模拟器里没开门的写为什么也落了地？

然后咱们动三次手。头一件的活最轻，把 tour.s 里 GPIOC 的门牌换成 GPIOD 的 0x40011400 重跑 trace，模拟器的名单里没有 GPIOD，看它报什么。第二件的活，把 odr.s 里 str 的偏移从 #12 改成 #16，在纸上算好新的门牌再跑，咱们对一遍 trace 里 WR 的地址和收货人，0x10 的偏移咱们在 C 语言的硬件侧面那一章手算过。第三件的活，把 rccgate.s 里开门的 0x10 换成 0x0，等于开门的动作压根没发生，咱们重跑对一遍 r4 和 r7，两个还是一样的 0x2000，模拟器的边界咱们亲手再按一遍。哪一问答不上来的话，咱们就翻回上面相应的段落再读一遍，问题按小节的顺序排下来，两座桥与挂载表一节的份量最重，占了两问。

::: tip 三层验证
- 🖥 电脑：odr、tour、rccgate、strh 四个固件的汇编、链接、反汇编，黄金模板 main 的展开，咱们全在开发电脑上真跑，贴的是真输出。
- 🔬 模拟器：本章主验证层。tour 的敲门、odr 的全程八笔、strh 的拒收、真固件开门的两窗、rccgate 没开门也落地的写入、时钟树快照，咱们全在 micro-forge 里真跑，快照即证据。矩阵、桥、时钟门控三样它没建模，咱们也真跑认下了边界。
- 🔌 真板：时钟没开写入白写的那一下、半字写被桥加倍成整字的那一下，还有 I-Code 与 System 真正的并行，等咱们把板子接上亲手看。
:::

---

内存系统的第二篇到这就收工了。上一篇摊的是地图，这一篇铺的是路：内核侧的三个口、中间的一座矩阵、通往 APB 的两座桥，一条 store 从译码站走到 GPIOC 的 ODR，每一站咱们都真跑对过。时钟那道前置门也验明白了，连着模拟器不拦它的边界一起验明白的。下一篇咱们看两块地皮自己的脾气：Flash 的页和写保护、64 MHz 下为什么非插两级等待不可、预取缓冲区怎么补救，流水线那一篇欠下的等待拍开销，也排给了存储器物理那一篇结清。SRAM 的字节访问和 volatile 在这里的必要性，也都在那一篇里等着咱们。咱们下一篇见。
