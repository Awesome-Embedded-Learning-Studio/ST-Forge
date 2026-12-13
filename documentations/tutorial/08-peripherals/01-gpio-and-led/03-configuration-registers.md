---
title: 配置寄存器与输出寄存器
description: 把一根引脚配成输出要在 CRL 或 CRH 里写哪四位，改一个位会不会伤到邻居，ODR、BSRR、BRR 三个写输出的寄存器各适合什么场合，咱们拿电脑上真跑的反汇编逐个对数。
chapter: 8
order: 3
tags:
  - blue-pill
  - gpio
difficulty: intermediate
---

# 配置寄存器与输出寄存器

上一页咱们钻进引脚里面认了四样部件，其中有一位没展开的调度员，就是决定输出驱动器开还是关、上下拉接还是不接的那个角色。这一页咱们把它的操作台翻出来，看完您应当能答上三件事：把 PC13 配成输出要写哪四位、写成什么数，改一根引脚的时候会不会动到邻居，还有写电平的三个寄存器 ODR、BSRR、BRR 各适合什么场合。

开工之前咱们把地基点一下名。GPIOC 住在哪个地址，[内存映射那一章算 GPIOC 地址的那一页](../../03-memory/01-memory-map/02-f103-on-the-map)已经带着您从 0x40000000 一路加法算出来了，算出来的就是 0x40011000。结构体指针怎么怼到这组寄存器上的问题，[C 语言的硬件侧面那一章](../../00-foundations/04-c-hardware-side/03-struct-pointer-and-registers)也摸过一遍了，结构体成员的偏移就是寄存器的偏移。所以这一页咱们全是在这个基础上加新东西，地址的事不再重算。

## CRL 和 CRH：四个位管一根引脚

调度员的操作台是两个配置寄存器。咱们翻开 RM0008 的 9.2.1 和 9.2.2 两节，手册在里面写明了两个事实：每个 GPIO 端口有两个 32 位的配置寄存器，CRL 管的是引脚 0 到 7，地址偏移定在了 0x00，CRH 管的是引脚 8 到 15，地址偏移定在了 0x04<RefLink id="1" preview="RM0008 Rev 21, 9.2.1：地址偏移 0x00，复位值 0x4444 4444" /><RefLink id="2" preview="RM0008 Rev 21, 9.2.2：地址偏移 0x04" />。一个端口的引脚一共是 16 根，两个 32 位的寄存器一人分一半，每根引脚就分到了 4 位。

这 4 位咱们再分两对看。低两位的名字是 MODEy（y 是引脚号），管的是方向和速度。高两位的名字是 CNFy，管的是接法。咱们把两对的编码整理成一张表，每一行都出自手册的位说明：

| 位对 | 取值 | 含义 |
| --- | --- | --- |
| MODEy[1:0] | 00 | 输入模式（复位后的默认状态） |
| MODEy[1:0] | 01 | 输出模式，最高 10 MHz |
| MODEy[1:0] | 10 | 输出模式，最高 2 MHz |
| MODEy[1:0] | 11 | 输出模式，最高 50 MHz |
| CNFy[1:0]（MODE 非 00 时） | 00 | 通用输出，推挽 |
| CNFy[1:0]（MODE 非 00 时） | 01 | 通用输出，开漏 |
| CNFy[1:0]（MODE 非 00 时） | 10 | 复用功能输出，推挽 |
| CNFy[1:0]（MODE 非 00 时） | 11 | 复用功能输出，开漏 |
| CNFy[1:0]（MODE 为 00 时） | 00 | 模拟模式 |
| CNFy[1:0]（MODE 为 00 时） | 01 | 浮空输入（复位后的默认状态） |
| CNFy[1:0]（MODE 为 00 时） | 10 | 上拉或下拉输入 |

查表的时候有个前提您得留神，CNFy 是双面的，同一个编码在输入和输出两种方向下的含义不同，所以您得看清 MODE 是不是 00，再去解释 CNF 的含义。复位值也是有讲究的，手册写明了 CRL 和 CRH 复位后都是 0x4444 4444，每个四位组都是一样的 0b0100。芯片一醒来的时候，全部的 16 根引脚就都停在浮空输入上，上一页引脚电路里输出驱动器整个关掉、上下拉一个都没接进去的那副姿态，落到寄存器层面就是复位值里的八个 4<RefLink id="1" />。

还有一条硬规定咱们别漏掉。手册在 GPIO 章的开头写明，这些寄存器必须按 32 位的字访问，用半字或字节访问都是不允许的<RefLink id="3" preview="RM0008 Rev 21, 9.1 与 9.2：寄存器必须按 32 位字访问，BSRR 与 BRR 用于原子读改" />。咱们在 C 语言的硬件侧面那一章见过的 `GPIO_TypeDef` 里清一色全是 `uint32_t`，您现在能看出来，头文件的结构体就是照着这个规定摆的。

## 把 PC13 配成输出：手算那四个位

咱们把模板固件 `project/0_template/main.c` 里配 PC13 的那几行关键代码翻出来给您看：

```c
GPIO_InitTypeDef def;
def.Mode = GPIO_MODE_OUTPUT_PP;
def.Pin = GPIO_PIN_13;
def.Speed = GPIO_SPEED_FREQ_LOW;
```

咱们要做的事，是把这几行翻译成 CRH 里的一个数。PC13 是 13 号的引脚，落在了 CRH 的辖区。CRH 里的引脚 8 到 15 按顺序排，每根占了 4 位，13 号排在了第 6 组，占的是第 23 到 20 位。这里头低两位是第 21 到 20 位的 MODE13，高两位是第 23 到 22 位的 CNF13。这个位置咱们不空口说，CMSIS 头文件里的宏把它写得明明白白，咱们 grep 一遍给您看：

```bash
cd third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include
grep -n "GPIO_CRH_MODE13_Pos\|GPIO_CRH_MODE13_Msk\|GPIO_CRH_CNF13_Pos\|GPIO_CRH_CNF13_Msk" stm32f103xb.h
```

```output
1576:#define GPIO_CRH_MODE13_Pos                  (20U)
1577:#define GPIO_CRH_MODE13_Msk                  (0x3UL << GPIO_CRH_MODE13_Pos)     /*!< 0x00300000 */
1579:#define GPIO_CRH_MODE13_0                    (0x1UL << GPIO_CRH_MODE13_Pos)     /*!< 0x00100000 */
1580:#define GPIO_CRH_MODE13_1                    (0x2UL << GPIO_CRH_MODE13_Pos)     /*!< 0x00200000 */
1628:#define GPIO_CRH_CNF13_Pos                   (22U)
1629:#define GPIO_CRH_CNF13_Msk                   (0x3UL << GPIO_CRH_CNF13_Pos)      /*!< 0x00C00000 */
1631:#define GPIO_CRH_CNF13_0                     (0x1UL << GPIO_CRH_CNF13_Pos)      /*!< 0x00400000 */
1632:#define GPIO_CRH_CNF13_1                     (0x2UL << GPIO_CRH_CNF13_Pos)      /*!< 0x00800000 */
```

MODE13 的起点是第 20 位，CNF13 的起点是第 22 位，跟咱们手数的 20 和 22 正好对上。接下去咱们定取值。`GPIO_MODE_OUTPUT_PP` 在 HAL 头文件里的值是 0x00000001u，它到 CNF 的翻译住在 HAL 源文件 `stm32f1xx_hal_gpio.c` 里，推挽输出对应的 `GPIO_CR_CNF_GP_OUTPUT_PP` 是 0x00000000u，注释写的就是表里那句 00 推挽。`GPIO_SPEED_FREQ_LOW` 的定义是 `GPIO_CRL_MODE0_1`，也就是 0b10 的编码，对应的是表里输出 2 MHz 那一档。四个位就定成了 CNF13 = 0b00、MODE13 = 0b10，合起来的半个字节是 0b0010。咱们用 python3 把整件事算完：

```bash
python3 - <<'EOF'
reset = 0x44444444
pos   = (13 - 8) * 4          # MODE13 在第 20 位
mode13 = 0b10
cnf13  = 0b00
nibble = (cnf13 << 2) | mode13
print(f"pin13 的半个字节 = CNF13({cnf13:02b}) MODE13({mode13:02b}) = 0b{nibble:04b}")
crh = (reset & ~(0xF << pos)) | (nibble << pos)
print(f"CRH 复位值 = 0x{reset:08X}")
print(f"按位计算出的 CRH = 0x{crh:08X}")
EOF
```

```output
pin13 的半个字节 = CNF13(00) MODE13(10) = 0b0010
CRH 复位值 = 0x44444444
按位计算出的 CRH = 0x44244444
```

咱们把结果念给您听。0x44244444 和复位值的差别只有一个四位组，第 6 组从 4 换成了 2，其余的 15 根引脚一位没动。所以要把 PC13 配成输出，答案就是往 CRH 的第 23 到 20 位写 0b0010，整个寄存器就落成了 0x44244444。

## 电脑上真跑：让固件自己交出这个数

手算完了，咱们让机器验一遍。黄金模板固件就在仓库里等着咱们，咱们拿 objdump 把 main 反汇编出来：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=main
```

```output
0800010c <main>:
 800010c:	e92d 4800 	stmdb	sp!, {fp, lr}
 8000110:	b086      	sub	sp, #24
 8000112:	f000 f8af 	bl	8000274 <HAL_Init>
 8000116:	f44f 5b00 	mov.w	fp, #8192	@ 0x2000
 800011a:	f000 f82b 	bl	8000174 <SystemClock_Config>
 800011e:	f04f 0c01 	mov.w	ip, #1
 8000122:	2102      	movs	r1, #2
 8000124:	2202      	movs	r2, #2
 8000126:	e9cd bc02 	strd	fp, ip, [sp, #8]
 800012a:	e9cd 1204 	strd	r1, r2, [sp, #16]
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
 8000146:	f000 f925 	bl	8000394 <HAL_GPIO_Init>
 800014a:	2201      	movs	r2, #1
 800014c:	f44f 5100 	mov.w	r1, #8192	@ 0x2000
 8000150:	4807      	ldr	r0, [pc, #28]	@ (8000170 <main+0x64>)
 8000152:	f000 fa2d 	bl	80005b0 <HAL_GPIO_WritePin>
 8000156:	f44f 707a 	mov.w	r0, #1000	@ 0x3e8
 800015a:	f000 f8af 	bl	80002bc <HAL_Delay>
 800015e:	f44f 5100 	mov.w	r1, #8192	@ 0x2000
 8000162:	4803      	ldr	r0, [pc, #12]	@ (8000170 <main+0x64>)
 8000164:	f000 fa28 	bl	80005b8 <HAL_GPIO_TogglePin>
 8000168:	e7f5      	b.n	8000156 <main+0x4a>
 800016a:	bf00      	nop
 800016c:	40021000 	.word	0x40021000
 8000170:	40011000 	.word	0x40011000
```

咱们对着源码念。0x2000 就是 `GPIO_PIN_13` 的值，ip 里装的 1 是 `GPIO_MODE_OUTPUT_PP`，两个 2 分别对应速度和上下拉的取值。底下那个 0x40011000 就是内存映射那一章算出来的 GPIOC 门牌，编译器把它当字面量嵌在了指令流的尾巴上。前面那段往 0x40021000 处的寄存器或一个 16 的操作，做的是给 GPIOC 开时钟的活，时钟门的事[启动与时钟那一章](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)讲过了，咱们这里不展开。

真正的 CRH 写入发生在 HAL_GPIO_Init 里面。您要是直接在 main 的反汇编里找 0x44244444 会扑个空，因为 HAL 写的是一段通用循环，数是运行时算出来的。咱们把相关窗口反汇编出来看：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_GPIO_Init
```

```output
 80003f4:	f8d1 a00c 	ldr.w	sl, [r1, #12]
 80003f8:	f1bc 0fff 	cmp.w	ip, #255	@ 0xff
 80003fc:	bf99      	ittee	ls
 80003fe:	46ae      	movls	lr, r5
 8000400:	4616      	movls	r6, r2
 8000402:	f105 0e04 	addhi.w	lr, r5, #4
 8000406:	f1a2 0620 	subhi.w	r6, r2, #32
 800040a:	f8de 0000 	ldr.w	r0, [lr]
 800040e:	fa08 f906 	lsl.w	r9, r8, r6
 8000412:	ea20 0009 	bic.w	r0, r0, r9
 8000416:	fa0a f606 	lsl.w	r6, sl, r6
 800041a:	4330      	orrs	r0, r6
 800041c:	f8ce 0000 	str.w	r0, [lr]
```

这段正是 HAL 源码里 `MODIFY_REG((*configregister), ((GPIO_CRL_MODE0 | GPIO_CRL_CNF0) << registeroffset), (config << registeroffset))` 那一行的机器形状。咱们带您走一遍。咱们的引脚号是 13，落在了大于等于 8 的半边，所以走的是 hi 分支，目标寄存器的地址算成 GPIOC 门牌加 4，落点就是 CRH 的地址。这个偏移的来历咱们给您交代一下。咱们拿引脚号 13 乘上每位占的 4 位就得到 52。因为 CRH 是从 8 号引脚起步的，咱们在这一侧算的就是 8 乘 4 等于 32。编译器把 HAL 源码里 `(position - 8u) << 2u` 那一步折成了这道减法。这道减法咱们一算，得数 20 正好是咱们手算的那个位号。它读出 CRH 装进了 r0，拿 0xF 左移了 20 位当掩码，清掉的是那 4 位，再把配置值（sl 里装的是速度 2，CNF 的取值是 0，所以合起来还是 2）左移了 20 位合进去，写回去了。咱们拿复位值 0x44444444 代进去跟着走，落进寄存器的正是 0x44244444，和 python3 算的数一致。

不过电脑这边只能核到指令会写什么，寄存器里真正读回来的数得拿开发板接调试器看，这件事咱们留在本页末尾的槽位里。为了让这个数以字面量的形式露一次脸，咱们又把模板复制到临时目录，写了一个不经过 HAL 的版本，直接给寄存器赋了值：

```c
RCC->APB2ENR |= RCC_APB2ENR_IOPCEN;   /* 给 GPIOC 开时钟（启动与时钟一章的正题） */
GPIOC->CRH = 0x44244444;              /* PC13：CNF13=00 推挽，MODE13=10 输出 2 MHz */
GPIOC->BSRR = GPIO_BSRR_BS13;         /* 一写置位，PC13 拉高 */
```

这个小程序咱们编成了固件，反汇编 main 的结果在这里：

```output
0800010c <main>:
 800010c:	f44f 5000 	mov.w	r0, #8192	@ 0x2000
 8000110:	2400      	movs	r4, #0
 8000112:	4a10      	ldr	r2, [pc, #64]	@ (8000154 <main+0x48>)
 8000114:	b082      	sub	sp, #8
 8000116:	6993      	ldr	r3, [r2, #24]
 8000118:	490f      	ldr	r1, [pc, #60]	@ (8000158 <main+0x4c>)
 800011a:	f043 0310 	orr.w	r3, r3, #16
 800011e:	6193      	str	r3, [r2, #24]
 8000120:	4b0e      	ldr	r3, [pc, #56]	@ (800015c <main+0x50>)
 8000122:	4a0f      	ldr	r2, [pc, #60]	@ (8000160 <main+0x54>)
 8000124:	604b      	str	r3, [r1, #4]
 8000126:	6108      	str	r0, [r1, #16]
 8000128:	9400      	str	r4, [sp, #0]
 800012a:	9b00      	ldr	r3, [sp, #0]
 800012c:	4293      	cmp	r3, r2
 800012e:	d805      	bhi.n	800013c <main+0x30>
 8000130:	9b00      	ldr	r3, [sp, #0]
 8000132:	3301      	adds	r3, #1
 8000134:	9300      	str	r3, [sp, #0]
 8000136:	9b00      	ldr	r3, [sp, #0]
 8000138:	4293      	cmp	r3, r2
 800013a:	d9f9      	bls.n	8000130 <main+0x24>
 800013c:	6148      	str	r0, [r1, #20]
 800013e:	9401      	str	r4, [sp, #4]
 8000140:	9b01      	ldr	r3, [sp, #4]
 8000142:	4293      	cmp	r3, r2
 8000144:	d8ef      	bhi.n	8000126 <main+0x1a>
 8000146:	9b01      	ldr	r3, [sp, #4]
 8000148:	3301      	adds	r3, #1
 800014a:	9301      	str	r3, [sp, #4]
 800014c:	9b01      	ldr	r3, [sp, #4]
 800014e:	4293      	cmp	r3, r2
 8000150:	d9f9      	bls.n	8000146 <main+0x3a>
 8000152:	e7e8      	b.n	8000126 <main+0x1a>
 8000154:	40021000 	.word	0x40021000
 8000158:	40011000 	.word	0x40011000
 800015c:	44244444 	.word	0x44244444
 8000160:	000c34ff 	.word	0x000c34ff
```

这回数就躺在指令流里了。0x44244444 被编进了 800015c 的字面量槽，前面的 `str r3, [r1, #4]` 把它写进 GPIOC 门牌加 4 的地方，落点就是 CRH 的地址。两条 `str r0` 分别落在了偏移 0x10 和 0x14 的地方，r0 里装的 0x2000，落点就是紧接着要讲的 BSRR 和 BRR。手算的数、HAL 运行时算的数、字面量里的数，三条证据链凑齐了。HAL 帮您把这些位操作包成了什么形状，咱们[下一页](./04-hal-versus-registers)再把两种写法并排比一遍，这里咱们不多占地方。

## 改一个位引脚会怎样

改一个位会发生什么，咱们把配置寄存器和输出数据分开看。CRL 和 CRH 没有按位写的入口，您想改 PC13 的模式，就得读出整个 CRH、改中间的 4 位、再写回去。写回去的那个字里，另外 15 个四位组必须是它们当前的值。您要是拿复位值 0x44444444 直接盖上去，而别的引脚已经被谁改过配置，那些改动就全被您抹掉了。所以在 CRL 和 CRH 上，改一个位就等于动了整个寄存器，邻居的配置全靠咱们把寄存器读回来才保得住。

输出数据那一半才是真正的陷阱。最直觉的翻转写法是 `GPIOC->ODR ^= (1u << 13)`，咱们看着它只是一行代码，编进机器就成了读、算、写三步：

```mermaid
flowchart LR
    A["读 ODR<br/>取回整个 16 位"] --> B["按位异或<br/>算出新值"]
    B --> C["写回 ODR<br/>覆盖整个寄存器"]
    I["中断在这三步中间插入<br/>把别的引脚改了"] -.-> C
    C -.->|"插队的改动<br/>被这一步覆盖"| R["邻居引脚的状态丢了"]
```

RM0008 对这件事是有明文的。手册的 9.1 节说，GPIO 的寄存器必须按 32 位字访问，BSRR 和 BRR 两个寄存器的用途，就是让软件对 GPIO 的寄存器做原子的读改访问，读和改的中间没有机会让中断插进来<RefLink id="3" />。手册的 9.1.2 节把话说得更直白，按位改 ODR 并不需要咱们关中断，因为一次 APB2 的写就能只动选中的那几位，选中的位写 1 就好，没选中的位不受影响<RefLink id="4" preview="RM0008 Rev 21, 9.1.2：置位复位寄存器写 1 选位，未选中的位不会被修改" />。

黄金固件里 HAL 是怎么躲开这三步的，咱们拿反汇编看：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_GPIO_TogglePin
```

```output
080005b8 <HAL_GPIO_TogglePin>:
 80005b8:	68c3      	ldr	r3, [r0, #12]
 80005ba:	ea01 0203 	and.w	r2, r1, r3
 80005be:	ea21 0103 	bic.w	r1, r1, r3
 80005c2:	ea41 4102 	orr.w	r1, r1, r2, lsl #16
 80005c6:	6101      	str	r1, [r0, #16]
 80005c8:	4770      	bx	lr
```

`ldr r3, [r0, #12]` 读的是偏移 0x0C 的 ODR，不过您注意最后写的是偏移 0x10，也就是 BSRR 的地址。当前是 1 的位被挪到高 16 位当复位请求，当前是 0 的位留在低 16 位当置位请求，一次写就完成了翻转，中断就插不进来了。BSRR 从头到尾只写了一次。

## 三个写输出的寄存器，各管什么场合

BSRR 咱们在上一节的反汇编里已经打过照面了。GPIO 端口里能影响引脚电平的寄存器有三个，RM0008 的 9.2.4 到 9.2.6 三节各给了一张位表<RefLink id="5" preview="RM0008 Rev 21, 9.2.4：ODR，地址偏移 0x0C" /><RefLink id="6" preview="RM0008 Rev 21, 9.2.5：BSRR，地址偏移 0x10" /><RefLink id="7" preview="RM0008 Rev 21, 9.2.6：BRR，地址偏移 0x14" />。咱们把它们的性格列在一起：

| 寄存器 | 偏移 | 位定义 | 读改性质 | 合适的场合 |
| --- | --- | --- | --- | --- |
| ODR | 0x0C | 低 16 位 ODRy，高 16 位保留 | 可读可写，写是整个 32 位字一次写，低 16 位定 16 根引脚 | 一次定多个引脚、需要回读输出值 |
| BSRR | 0x10 | 低 16 位 BSy 置位，高 16 位 BRy 复位 | 只写，写 1 生效，写 0 不管 | 中断里、多处共享的引脚、一次同时置位和复位不同引脚 |
| BRR | 0x14 | 低 16 位 BRy 复位 | 只写，写 1 生效 | 只想复位某几位时省一条移位 |

ODR 是最直的那个。低 16 位里的一根引脚对应一位，咱们写整个 32 位字，低 16 位一次就把 16 根引脚的状态定好了，它还能被咱们读回来。而且[内存映射那一章讲位带的那一页](../../03-memory/01-memory-map/04-bit-band)讲过外设区整个落在位带别名区里，ODR 的每一位在别名区都有一个字的门牌，往那个字地址写就是原子地写对应的位，这是 ODR 自带的原子通道。代价就是上面看到的三步陷阱，所以直接读写 ODR 的代码，中断的时机您得自己掂量。

BSRR 是手册钦点的原子入口。它把置位和复位装在了同一个 32 位字里，低 16 位写 1 就把对应的 ODR 位置成 1，高 16 位写 1 就把对应的 ODR 位置成 0，写 0 的位一律不碰。手册还给了一条细则，同一个位的 BS 和 BR 都写 1 时，赢的是置位<RefLink id="6" />。它是只写不读的，要回读输出值的时候，您还得走 ODR。黄金固件里的 HAL_GPIO_WritePin 一共就三条指令，咱们贴出来：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_GPIO_WritePin
```

```output
080005b0 <HAL_GPIO_WritePin>:
 80005b0:	b902      	cbnz	r2, 80005b4 <HAL_GPIO_WritePin+0x4>
 80005b2:	0409      	lsls	r1, r1, #16
 80005b4:	6101      	str	r1, [r0, #16]
 80005b6:	4770      	bx	lr
```

参数是 SET 的时候，它原样把 0x2000 写进偏移 0x10 的 BSRR 低半字，咱们在前面的实参里见过这个写法。参数是 RESET 的时候，它把数左移了 16 位，变成了 0x20000000，落进 BSRR 的高半字。函数短到没有一行是多余的，因为底层的操作本来就只需要一次写。模板 main.c 里的那句 `HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13)` 每秒翻一次 PC13，灯就一闪一灭的，驱动力就是刚才那段反汇编里的那一次 BSRR 写。

BRR 您可以看成 BSRR 低半字的分身。低 16 位的 BRy 写 1 就复位对应的位，功能跟 BSRR 的高半字完全一样，手册给它的位名都是一样的<RefLink id="7" />。用法的差别咱们看一眼，想复位一位的话，走 BSRR 得准备 0x20000000 这样的大数，走 BRR 的话只要 0x2000。咱们那个不经过 HAL 的小程序里，拉低用的就是 `GPIOC->BRR = GPIO_BRR_BR13`，反汇编里它就是落在偏移 0x14 的 `str r0, [r1, #20]`。

该用哪个的话，咱们把立场亮出来。中断处理函数里和会被多处写的引脚，咱们选 BSRR 或 BRR，因为一次写是不留插队窗口的。成批初始化或者确实要回读的场合，您用 ODR，不过中断的时机您要想清楚，或者干脆绕道位带别名的通道。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读写寄存器就够了）。
要观察什么：咱们把 CRH 里 PC13 那个四位组换成别的几档，分别试 CNF13=01 的开漏输出、MODE13=00 的浮空输入和 CNF13=00 加 MODE=00 的模拟模式，每档都用调试器把 CRH、ODR 和 IDR 的读数读回来，同时看板上的 LED。
预期现象：这一板的灯是低电平点亮的，靠的是引脚灌电流，所以换成开漏之后写 0 的那一路照常能拉低，灯的现象跟推挽基本一样，这个结果本身就是个有意思的答案。等咱们换成了浮空输入或模拟模式之后，输出驱动器就关断了，ODR 里写的值不再驱动引脚，灯就应当熄灭了，IDR 读回来的数跟着引脚实际电压走。咱们预期推挽那档读回的 CRH 是 0x44244444，依据是手册 9.2.2 的位表。
手册依据：RM0008 Rev 21 的 9.2.2 节位表，加上 9.1.8 节输出模式的结构说明。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 收拢一下

这一页咱们把调度员的操作台看全了。要把一根引脚配成输出的话，您就写 CRL 或 CRH 里属于它的 4 位，PC13 那组是 CRH 第 23 到 20 位的 0b0010，整个寄存器就落成了 0x44244444。这个数咱们手算过，也让 HAL 在运行时替咱们算过，还让它以字面量的形式躺进过咱们自己编的固件。改一根引脚的时候要护住邻居，护的办法咱们数过了三样：CRL 和 CRH 是靠读出来护的，ODR 是靠位带别名护的，最省心的入口是 BSRR 和 BRR 的一次写，写下去就原子地生效。HAL 那一层把同一件事包成了什么形状，咱们下一页把两种写法摆在一起比。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.1"
    quotes="Address offset: 0x00, Reset value: 0x4444 4444 || In output mode (MODE[1:0] > 00): 00: General purpose output push-pull || Output mode, max speed 2 MHz."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.2"
    quotes="Port configuration register high (GPIOx_CRH), Address offset: 0x04"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.1, 9.2"
    quotes="the I/O port registers have to be accessed as 32-bit words (half-word or byte accesses are not allowed) || The purpose of the GPIOx_BSRR and GPIOx_BRR registers is to allow atomic read/modify accesses to any of the GPIO registers. This way, there is no risk that an IRQ occurs between the read and the modify access."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.1.2"
    quotes="it is possible to modify only one or several bits in a single atomic APB2 write access || The unselected bits will not be modified."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.4"
    quotes="Port output data register (GPIOx_ODR), Address offset: 0x0C"
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.5"
    quotes="If both BSx and BRx are set, BSx has priority."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.6"
    quotes="Port bit reset register (GPIOx_BRR), Address offset: 0x14"
  />
</ReferenceCard>
