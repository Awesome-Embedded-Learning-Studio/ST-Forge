---
title: C 语言的硬件侧面：寄存器代码为什么长成那个样子
---

# C 语言的硬件侧面：寄存器代码为什么长成那个样子

环境搭建那一章收工的时候，咱们手里已经有了一整套工具链：arm-none-eabi-gcc 能编出给板子的程序，OpenOCD 能把固件烧进板子的 Flash，GDB 能调试跑起来的程序。这一章咱们让板子歇着，咱们一次都不碰它，要练的东西全在开发电脑上，任何装了 gcc 的环境都跟得上。为什么要专门补一轮 C 语言？因为等咱们翻开黄金模板的代码，扑面而来的全是 uint32_t、|=、->、volatile 这些写法，教科书的 C 语言课很少讲它们。每一个都对应着硬件带来的一条现实约束。这一章咱们把这层侧面一次补齐。

来路交代在前面：这一章咱们贴的每段输出都是真跑出来的。能在电脑上执行的例子，咱们用开发电脑的 gcc（x86-64）真编真跑。汇编对照用 arm-none-eabi-gcc 按 Cortex-M3 的目标真编，反汇编的活交给 objdump，跟咱们板子用的是同一套工具链，编出的指令就是给这颗内核的。咱们随时可以在自己机器上复现每一个结果。

## 宽度不能靠猜：寄存器操作为什么不用 int

咱们从最不起眼的一件事问起：int 到底多宽？很多人写了多年 C 也答不上来，因为答案是浮动的：C 标准只承诺了 int 至少要装下 16 位，具体多宽是编译器替目标平台定的。空讲是没意思的，咱们这就在电脑上把这件事跑出来看：

```c
#include <stdio.h>
#include <stdint.h>
#include <limits.h>

int main(void)
{
    printf("sizeof(char)     = %zu\n", sizeof(char));
    printf("sizeof(short)    = %zu\n", sizeof(short));
    printf("sizeof(int)      = %zu\n", sizeof(int));
    printf("sizeof(long)     = %zu\n", sizeof(long));
    printf("sizeof(void *)   = %zu\n", sizeof(void *));
    printf("sizeof(uint32_t) = %zu\n", sizeof(uint32_t));
    printf("INT_MAX    = %d\n", INT_MAX);
    printf("UINT32_MAX = %u\n", UINT32_MAX);
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 width.c -o width
$ ./width
sizeof(char)     = 1
sizeof(short)    = 2
sizeof(int)      = 4
sizeof(long)     = 8
sizeof(void *)   = 8
sizeof(uint32_t) = 4
INT_MAX    = 2147483647
UINT32_MAX = 4294967295
```

本机跑出来的结果是 int 4 字节、long 8 字节。咱们再拿同一门语言去问那套给 Cortex-M3 干活的编译器。不用真编什么程序，它替目标量好的尺寸全写在预定义宏里，`-dM -E` 让它把量好的宏整个倒出来，咱们筛出宽度那几条：

```console
$ echo | gcc -dM -E - | grep -E '__SIZEOF_(INT|LONG|SHORT|POINTER)__'
#define __SIZEOF_POINTER__ 8
#define __SIZEOF_LONG__ 8
#define __SIZEOF_INT__ 4
#define __SIZEOF_SHORT__ 2
$ echo | arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -dM -E - | grep -E '__SIZEOF_(INT|LONG|SHORT|POINTER)__'
#define __SIZEOF_INT__ 4
#define __SIZEOF_POINTER__ 4
#define __SIZEOF_LONG__ 4
#define __SIZEOF_SHORT__ 2
```

咱们还在同一台电脑上，用的还是同一个 gcc 家族，变的只是目标：long 从 8 字节缩成了 4 字节，指针也从 8 缩到了 4。而 uint32_t 两边都是 4，这个名字的宽度由标准直接规定：无符号、恰好 32 位，编译器和目标谁也改不动它的宽度。这就是咱们说的**定宽类型**，后面咱们写寄存器，类型只用这一批定宽的。

为什么这件事对咱们要紧？到讲结构体指针的时候咱们会看到，摸寄存器的手法是把一个结构体摆到固定地址上，结构体成员一格一格对应芯片里物理排好的寄存器。BSRR（置位复位寄存器）在芯片里就是实打实的 32 位，没有商量的余地。成员要是写成了 int，在本机上占的恰好也是 4 字节，布局只是运气好蒙对的，等哪天换了目标、换了编译器，就可能跟手册对不上了。而定宽类型一用上，宽度就不用赌运气了，标准替咱们担着。

光有宽度其实还不够，还有符号的事。寄存器里存的不是数，而是**位模式**，32 个开关状态的快照。咱们拿掩码筛它的时候要的是逻辑右移（高位补 0），而有符号数右移，gcc 给的是算术右移（高位补符号位）。咱们跑一段对比：

```c
#include <stdio.h>
#include <stdint.h>

int main(void)
{
    int32_t  s = INT32_MIN;
    uint32_t u = 0x80000000u;

    printf("int32_t  min        >> 4 = 0x%08X\n", (uint32_t)(s >> 4));
    printf("uint32_t 0x80000000 >> 4 = 0x%08X\n", u >> 4);
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 shift.c -o shift
$ ./shift
int32_t  min        >> 4 = 0xF8000000
uint32_t 0x80000000 >> 4 = 0x08000000
```

咱们拿同一个 0x80000000 对比，unsigned 的版本右移 4 位得到 0x08000000，高位补的全是 0。signed 的版本得到 0xF8000000，右移腾出来的高 4 位全被符号 1 填满，咱们要是拿它当掩码去测位，测出来全是亮的，结果全错。所以两个习惯从今天起定下：类型用无符号的定宽类型，位掩码写成 1u 而不是 1。那个 u 是必需的，`1 << 31` 把 1 挪进 32 位 int 的符号位，标准直接判了未定义行为，`1u << 31` 才是干净的写法。

同一家族还有两个更窄的：一个字节宽的 uint8_t，两个字节宽的 uint16_t。咱们后面碰字节访问、半字写入时它们会出场，道理跟 uint32_t 的是同一条。

## 跟单个位打交道：置位、清位、翻转、测位

一个 32 位的寄存器里挤着 32 个开关。拿 GPIO 的输出数据寄存器 ODR 来说，每根引脚都占了一位，咱们点 PC13 的灯，动的只能是第 13 位，旁边的 31 位一个都不能乱动，邻位可能正干着别的活。C 语言没有只改一位的运算符，咱们靠与、或、异或三种位运算，组合出嵌入式代码里天天见的四个惯用法：

| 想干的活 | 一行写法 | 效果 |
| --- | --- | --- |
| 置位 | `reg \|= BIT(n)` | 第 n 位强制变 1，别的位不动 |
| 清位 | `reg &= ~BIT(n)` | 第 n 位强制变 0，别的位不动 |
| 翻转 | `reg ^= BIT(n)` | 第 n 位 0 变 1、1 变 0 |
| 测位 | `(reg >> n) & 1u` | 读出第 n 位是 0 还是 1 |

咱们把四个惯用法写成宏，写出来的样子就在下面：

```c
#include <stdio.h>
#include <stdint.h>

#define BIT(n)             (1u << (n))
#define SET_BIT(reg, n)    ((reg) |=  BIT(n))
#define CLEAR_BIT(reg, n)  ((reg) &= ~BIT(n))
#define TOGGLE_BIT(reg, n) ((reg) ^=  BIT(n))
#define READ_BIT(reg, n)   (((reg) >> (n)) & 1u)

static void dump(const char *label, uint32_t reg)
{
    printf("%-24s 0x%08X  ", label, reg);
    for (int i = 31; i >= 0; i--) {
        putchar((reg & BIT(i)) ? '1' : '0');
        if (i > 0 && i % 8 == 0) {
            putchar(' ');
        }
    }
    putchar('\n');
}

int main(void)
{
    uint32_t odr = 0x00000000u;

    dump("start", odr);
    SET_BIT(odr, 13);
    dump("after SET_BIT(odr, 13)", odr);
    CLEAR_BIT(odr, 13);
    dump("after CLEAR_BIT(odr, 13)", odr);
    TOGGLE_BIT(odr, 5);
    dump("after TOGGLE_BIT(odr, 5)", odr);
    printf("READ_BIT(odr, 5)  = %u\n", READ_BIT(odr, 5));
    printf("READ_BIT(odr, 13) = %u\n", READ_BIT(odr, 13));
    return 0;
}
```

咱们拿一个 uint32_t 变量当 ODR 的替身操练，程序把每一步的值按十六进制和二进制都打出来：

```console
$ gcc -Wall -Wextra -O2 bitops.c -o bitops
$ ./bitops
start                    0x00000000  00000000 00000000 00000000 00000000
after SET_BIT(odr, 13)   0x00002000  00000000 00000000 00100000 00000000
after CLEAR_BIT(odr, 13) 0x00000000  00000000 00000000 00000000 00000000
after TOGGLE_BIT(odr, 5) 0x00000020  00000000 00000000 00000000 00100000
READ_BIT(odr, 5)  = 1
READ_BIT(odr, 13) = 0
```

咱们对着输出走读一遍。SET_BIT 之后值成了 0x00002000，二进制里就第 13 位亮了一个 1，0x2000 正是 1 左移 13 位的结果，这就是 PC13 在 ODR 里的位置。CLEAR_BIT 又把它归了 0，TOGGLE_BIT 把第 5 位翻了面，READ_BIT 如实报出了 1 和 0。四个动作没有一次惊动了邻居位。

宏身上那层密密麻麻的括号值得多看一眼。宏本身就是纯文本的替换，咱们哪天写出 SET_BIT(odr | mask, n - 1) 这样的实参，少了一层括号，展开出来的运算次序就全乱了。惯例的写法是每个参数各套一层、整体再套一层。清位那个 ~BIT(n) 也值得咱们手算一遍：BIT(13) 是 0x00002000，按位取反就成了 0xFFFFDFFF，再与上原来的值，除了第 13 位被强制归 0，别的位原样通过。式子是不用背的，手算过了这一遍，往后见了四个惯用法咱们就都认得。

测位的惯用法也常有人不写成宏，换成内联函数的写法，咱们真跑过一遍：

```c
static inline uint32_t read_bit(uint32_t reg, uint32_t n)
{
    return (reg >> n) & 1u;
}
```

```console
$ gcc -Wall -Wextra -O2 inline_test.c -o inline_test
$ ./inline_test
read_bit(odr, 5)  = 1
read_bit(odr, 13) = 0
```

两种写法是各有长短的。宏的长处是不挑类型，函数的长处是有类型检查，传错了参数编译器当场就会报错。咱们后面的工程里两种都会见到。

咱们还得留意一层别扭：|= 这类写法要读、改、写回三步走，三步中间要是有人插进来改了同一个寄存器，就出了乱子。GPIO 为此专门备了一个叫 BSRR 的寄存器，写它一步就到位了，等讲 GPIO 外设的那一章咱们用 BSRR 正面收拾它。

## 结构体指针：把一排寄存器装进一个名字

课程总览咱们埋过一句伏笔：`GPIOC->BSRR = ...` 这样的代码，看着是写内存的普通赋值，骨子里驱动的却是硬件。接下来咱们兑现第一步，看懂这行代码的 C 语言构造。至于 0x40011000 这串地址从哪来、4GB 空间怎么划的，那是内存映射那一章的正题，到时候咱们手算一串地址跟手册核对。

咱们翻开 RM0008（课程总览分工表里 ST 的那本参考手册）GPIO 那章的寄存器表，一个 GPIO 端口就是排成一排的七个寄存器，每个的宽度都是 4 字节，地址一步步往上加：

| 寄存器 | 中文名 | 偏移 |
| --- | --- | --- |
| CRL | 配置低寄存器 | 0x00 |
| CRH | 配置高寄存器 | 0x04 |
| IDR | 输入数据寄存器 | 0x08 |
| ODR | 输出数据寄存器 | 0x0C |
| BSRR | 置位复位寄存器 | 0x10 |
| BRR | 复位寄存器 | 0x14 |
| LCKR | 锁定寄存器 | 0x18 |

而 C 语言里恰好有一种东西天生就是这个形状：结构体。成员一个接一个地摆放，uint32_t 的成员正好 4 字节一步。ST 的官方头文件干脆就用一个结构体把整排寄存器描出来，咱们照它的样子写一份：

```c
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>

typedef volatile struct {
    uint32_t CRL;   /* 0x00 */
    uint32_t CRH;   /* 0x04 */
    uint32_t IDR;   /* 0x08 */
    uint32_t ODR;   /* 0x0C */
    uint32_t BSRR;  /* 0x10 */
    uint32_t BRR;   /* 0x14 */
    uint32_t LCKR;  /* 0x18 */
} GPIO_TypeDef;

#define GPIOC_BASE  0x40011000UL
#define GPIOC       ((GPIO_TypeDef *)GPIOC_BASE)

int main(void)
{
    printf("sizeof(GPIO_TypeDef) = %zu\n", sizeof(GPIO_TypeDef));
    printf("offsetof CRL  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, CRL));
    printf("offsetof CRH  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, CRH));
    printf("offsetof IDR  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, IDR));
    printf("offsetof ODR  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, ODR));
    printf("offsetof BSRR = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, BSRR));
    printf("offsetof BRR  = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, BRR));
    printf("offsetof LCKR = 0x%02X\n", (unsigned)offsetof(GPIO_TypeDef, LCKR));
    printf("GPIOC_BASE + offsetof(BSRR) = 0x%08lX\n",
           (unsigned long)GPIOC_BASE + offsetof(GPIO_TypeDef, BSRR));
    printf("&GPIOC->BSRR = %p\n", (void *)&GPIOC->BSRR);
    return 0;
}
```

咱们把手册里的偏移写成注释，再让编译器自己交代它给成员安排的位置。offsetof 问的是“这个成员离结构体开头多远”，用本机的 gcc 真跑：

```console
$ gcc -Wall -Wextra -O2 gpio_typedef.c -o gpio_typedef
$ ./gpio_typedef
sizeof(GPIO_TypeDef) = 28
offsetof CRL  = 0x00
offsetof CRH  = 0x04
offsetof IDR  = 0x08
offsetof ODR  = 0x0C
offsetof BSRR = 0x10
offsetof BRR  = 0x14
offsetof LCKR = 0x18
GPIOC_BASE + offsetof(BSRR) = 0x40011010
&GPIOC->BSRR = 0x40011010
```

sizeof 报了 28，是七个成员各乘 4 字节的结果，中间没有一丝的空隙，四字节的成员自然对齐到四字节的边界，布局跟手册里的表严丝合缝。底下两行才是正主：GPIOC 的起始地址是 0x40011000，RM0008 的存储器映射表里查来的，加上 offsetof 算出的 0x10，得到了 0x40011010。咱们再把 `&GPIOC->BSRR` 打出来，打出来的还是同一个数。课程总览里的那句 `GPIOC->BSRR = ...`，写的就是这个地址。C 的一行结构体成员赋值，落到机器的层面，就是往地址 0x40011010 写数。

那行 `#define GPIOC ((GPIO_TypeDef *)GPIOC_BASE)` 就是全部机关：把一个整数地址硬转成结构体指针。往后咱们写 `GPIOC->ODR`、`GPIOC->BSRR`，写的是结构体成员，摸的是物理寄存器。这个手法在电脑上只能算地址、不能真写，电脑的内存里 0x40011010 没住着 GPIO，真去写的话程序当场就段错误了。地址算术哪台电脑都能练，真写进去的活儿得等板子和模拟器来接。

光看 C 还不过瘾，咱们把一次成员写入编成 Cortex-M3 的指令看看。咱们让 led_on 来点亮板载灯。板载灯是低电平点亮的，所以要把 PC13 拉低，而 BSRR 的高 16 位写 1 正好把对应引脚清 0，于是写下了 `1u << (13u + 16u)`：

```c
#include <stdint.h>

typedef volatile struct {
    uint32_t CRL;
    uint32_t CRH;
    uint32_t IDR;
    uint32_t ODR;
    uint32_t BSRR;
    uint32_t BRR;
    uint32_t LCKR;
} GPIO_TypeDef;

void led_on(volatile GPIO_TypeDef *gpio)
{
    gpio->BSRR = 1u << (13u + 16u);
}
```

咱们用板子同款工具链编一下再反汇编：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c bsrr_store.c -o bsrr_store.o
$ arm-none-eabi-objdump -d bsrr_store.o

bsrr_store.o:     file format elf32-littlearm

Disassembly of section .text:

00000000 <led_on>:
   0:	f04f 5300 	mov.w	r3, #536870912	@ 0x20000000
   4:	6103      	str	r3, [r0, #16]
   6:	4770      	bx	lr
```

咱们编出来的 led_on 一共就三条指令。mov.w 把 0x20000000 装进了 r3，正是 1 左移 29 位的结果。str 把 r3 写到 r0 指向的地址再加 16 的地方，r0 里住的是咱们传进来的 gpio 指针，ARM 家的函数头一个参数就放这，细的等处理器本体那一章再说。这个 16 不是别的，正是 offsetof 算出来的 BSRR 偏移，编译器把结构体布局直接编进了指令。咱们把这一行 C 的旅程再走一遍：`gpio->BSRR = ...` 一句话，到汇编就只剩一条 store 了，落在 0x40011010 这个地址上。写内存就是拧硬件的旋钮，课程总览里四个字的答案，咱们今天亲手摸到了第一步。

至于 GPIOC 为什么住在 0x40011000、隔壁 GPIOB 为什么是 0x40010C00，大图咱们不在这章摊开。内存映射那一章咱们把 4GB 空间一个区段一个区段认过去，到时候这些地址能自己手算、能拿手册核对。

## volatile：少一个词，轮询就变成死循环

前面咱们摸到了“往寄存器写”，硬件编程的另一半是“等寄存器变”：咱们等串口把上一帧发完，等 Flash 的操作完成，等 ADC 的数据就绪。最朴素的等法是轮询，反复地读一个变量，读到它变了为止。咱们写一个最小的轮询：

```c
#include <stdint.h>

uint32_t flag = 0;

int main(void)
{
    while (flag == 0) {
    }
    return 0;
}
```

flag 的初值是 0，循环体是空的。按咱们的本意，这个 while 要一遍一遍地读 flag，直到外面的谁把它改成 1。而问题在于，编译器也读了这个程序。在 C 的世界里，一个普通变量的值只能被程序自己的语句改变，而循环体里没有一条语句写 flag，于是编译器有充分的理由认定它永远是 0：读一次就够了，剩下的循环原地空转。咱们不能空口无凭，拿同一个 poll.c 的源码，用两种优化等级的档位编给 Cortex-M3 看看，-O0 原封不动地翻译，-O2 是咱们平时开的常规优化：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O0 -c poll.c -o poll_O0.o
$ arm-none-eabi-objdump -d poll_O0.o
...
00000000 <main>:
   0:	b480      	push	{r7}
   2:	af00      	add	r7, sp, #0
   4:	bf00      	nop
   6:	4b04      	ldr	r3, [pc, #16]	@ (18 <main+0x18>)
   8:	681b      	ldr	r3, [r3, #0]
   a:	2b00      	cmp	r3, #0
   c:	d0fb      	beq.n	6 <main+0x6>
   e:	2300      	movs	r3, #0
  10:	4618      	mov	r0, r3
  12:	46bd      	mov	sp, r7
  14:	bc80      	pop	{r7}
  16:	4770      	bx	lr
  18:	00000000 	.word	0x00000000
```

咱们从 -O0 看起。咱们不用会写汇编，只看跳转：地址 c 的 beq.n（相等则跳）在 flag 为 0 时跳回地址 6，而 6 正是重新取 flag 地址、重新读 flag 值的地方。每一圈都真的重读一遍内存，咱们期望的行为完整保留。没开优化的时候，编译器偷不了懒。

咱们再看 -O2，死循环的出生证明就在这：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c poll.c -o poll_O2.o
$ arm-none-eabi-objdump -d poll_O2.o
...
00000000 <main>:
   0:	4b02      	ldr	r3, [pc, #8]	@ (c <main+0xc>)
   2:	681b      	ldr	r3, [r3, #0]
   4:	b10b      	cbz	r3, a <main+0xa>
   6:	2000      	movs	r0, #0
   8:	4770      	bx	lr
   a:	e7fe      	b.n	a <main+0xa>
   c:	00000000 	.word	0x00000000
```

地址 0 和 2 把 flag 读进 r3，这是整个程序里唯一的一次读。地址 4 的 cbz（为零则跳）发现是 0，跳到地址 a。地址 a 的 b.n（无条件跳）的目标就是 a，也就是它自己的地址。接下来发生的事就一成不变了：CPU 干的事只剩反复“跳到自己”，再也没有一条指令去碰内存了，硬件哪怕在这一毫秒就把 flag 改成了 1，这段程序也永远不会知道了。咱们顺带认一下末尾那行 .word，它是给取地址指令存常数的字面量池，还没链接所以是 0，链接后才会填上 flag 的真地址，不影响咱们今天读的循环结构。

咱们手里是同一份代码，-O0 编出来的能用，-O2 编出来的卡死。这其实不是编译器有毛病，是咱们没把话说全。C 的规则本来就假设没有别人的手，而硬件编程里偏偏全是别人的手：

| 谁的手在改它 | 咱们的场景 |
| --- | --- |
| 硬件 | 内存映射的寄存器，状态位被外设自己改 |
| 中断服务函数 | 跟主循环共享的标志变量，另一条执行流在写 |
| 另一个线程 | 板子上咱们基本碰不到，电脑上演示用 |

专门干这件事的词就是 **volatile**。咱们把声明那行换成 `volatile uint32_t flag = 0;`，其余的一字不改（存成 pollv.c），再用同样的 -O2 编：

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c pollv.c -o pollv_O2.o
$ arm-none-eabi-objdump -d pollv_O2.o
...
00000000 <main>:
   0:	4a02      	ldr	r2, [pc, #8]	@ (c <main+0xc>)
   2:	6813      	ldr	r3, [r2, #0]
   4:	2b00      	cmp	r3, #0
   6:	d0fc      	beq.n	2 <main+0x2>
   8:	2000      	movs	r0, #0
   a:	4770      	bx	lr
   c:	00000000 	.word	0x00000000
```

咱们看 volatile 版：载入指令 ldr 现在住进了循环里，beq.n 跳回的地址是 2，正是重新读 flag 的 ldr。每一圈都真的在读，外面的改动下一圈就能看见。这就是 volatile 的全部作用，它不替咱们加速，也不替咱们加锁，只下一条禁令：对这个变量的每次访问都要原样发生，不许删、不许合并、不许挪走其中的任何一样。

电脑上咱们还能把死循环当场跑起来看。下面这个程序用一个睡一秒的线程扮演“硬件”，一秒后把 ready 的值置成 1。workerv.c 跟它的差别只有 volatile 一个词：

```c
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <unistd.h>

static uint32_t ready = 0;

static void *hardware_role(void *arg)
{
    (void)arg;
    sleep(1);
    ready = 1u;
    return NULL;
}

int main(void)
{
    pthread_t tid;
    pthread_create(&tid, NULL, hardware_role, NULL);
    while (ready == 0u) {
    }
    puts("ready is 1 now, loop exits");
    pthread_join(tid, NULL);
    return 0;
}
```

咱们在本机 gcc 上真跑，两边都套上两秒的 timeout（本机是 x86-64 的 gcc，现象跟 ARM 侧的道理是一样的）：

```console
$ gcc -Wall -Wextra -O2 worker.c -o worker -pthread
$ timeout 2 ./worker
$ echo $?
124
$ gcc -Wall -Wextra -O2 workerv.c -o workerv -pthread
$ timeout 2 ./workerv
ready is 1 now, loop exits
$ echo $?
0
```

没有 volatile 的版本两秒后还在原地跳，到点就被 timeout 强杀了，退出码 124 说的就是这回事。加了 volatile 的版本一秒钟就看见 ready 变 1，正常退出了。线程的场景严格讲该用原子量，咱们这里只是借它把原理演出来，板子上真正的别人的手，指的就是硬件和中断。

现在咱们回头看 gpio_typedef.c 开头那个 typedef volatile struct，那个 volatile 就是在说：这一排变量住在外设地址上，访问别给我省。内存映射寄存器、中断与主程序共享的标志，是咱们这门课里 volatile 的两大主场。也别说它是万灵的，volatile 保证的只是每次访问都发生，它当不了锁，也拦不住中断把咱们的读改写劈成两半，那类的麻烦得另想办法，咱们到异常与中断那一章会正面遇到。

## 函数指针：把语法拿下，中断那一章见

咱们的最后一站是个语法劝退大户：函数指针。咱们把它当普通东西看，函数编译出来的就是一段指令，而指令也是放在内存里、有地址的东西，能存函数地址的变量就是函数指针。咱们写个最小的程序，用一张表存了两个函数、再按下标调用：

```c
#include <stdio.h>

static void led_on(void)
{
    puts("PC13 pull low, LED on");
}

static void led_off(void)
{
    puts("PC13 pull high, LED off");
}

int main(void)
{
    void (*const handlers[2])(void) = { led_on, led_off };

    handlers[0]();
    handlers[1]();

    printf("handlers[0] = %p, led_on  = %p\n",
           (void *)handlers[0], (void *)&led_on);
    printf("handlers[1] = %p, led_off = %p\n",
           (void *)handlers[1], (void *)&led_off);
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 fnptr.c -o fnptr
$ ./fnptr
PC13 pull low, LED on
PC13 pull high, LED off
handlers[0] = 0x57e276c171c0, led_on  = 0x57e276c171c0
handlers[1] = 0x57e276c171b0, led_off = 0x57e276c171b0
```

头两行是 `handlers[0]();` 和 `handlers[1]();` 的效果，跟咱们直接写 `led_on();` 没有差别。后两行咱们把表项和函数本体的地址都打出来，两个数是一模一样的，表里存的就是函数的入口地址。本机开了地址随机化，每次跑地址都不同，但表项跟函数本体打出来的是同一个数。

咱们把声明那行单独拎出来念：`void (*const handlers[2])(void)`。handlers 这个名字的底下是个数组、两个元素，每个元素装的是指针，指向的是无参数、无返回的函数，const 说明表建好了之后就不再动。C 的声明语法到这就到顶了，再没有更绕的。这一行咱们念熟，往后读向量表、读回调注册就都不怵了。

它为什么是嵌入式必修？因为中断来的时候，硬件干的事就是“查表，按表项里的地址跳过去”。表的名字叫向量表，表项装的就是函数指针。咱们以后写的 EXTI15_10_IRQHandler、SysTick_Handler，从来没有人用 C 的语法调用过它们，是硬件按表把地址装进 PC（程序计数器，CPU 下一条要取的指令就存在这）。咱们这门课后面有两场戏跟它直接相关：异常与中断那一章把向量表的结构摊开，启动那一章咱们逐行读启动文件，亲眼看到表被摆进 Flash 的最前面。咱们这里卖个关子，向量表的第 0 项装的还不是函数指针，是栈顶的初值，为什么是它，到时候有整整一章的内容可以讲。

函数指针平日的用场也不少，回调注册、状态机跳表之类的都算。而驱动把“怎么发一个字节”当成参数递了进去，同样是常见的用法。语法咱们已经拿下了，用场咱们后面一章一章自然会遇到。

## 合上文档，自检一下

这一章咱们没有板子可看，验证的活全在电脑上。咱们合上文档，试着不查资料回答下面的几个问题：

- 寄存器操作为什么不用 int，uint32_t 拿什么保证了什么？
- 想把一个寄存器的第 5 位清 0、别的位原样不动，一行怎么写？
- GPIOC->BSRR 的地址 0x40011010 是怎么一步步算出来的？
- volatile 是说给谁听的，少了它 -O2 下的轮询会变成什么样子，为什么？
- 中断处理函数为什么从来没人显式调用，是谁在调它？

然后咱们动一次手，二十分钟也就够了。把 poll.c 的源码原样存下来，用 -O0 和 -O2 的档位各编一次，objdump 的输出各看一眼，找到跳到自己的 b.n，亲眼看一遍死循环长什么样。再把声明里的 volatile 删掉或加回去各编一次，看载入的指令怎么搬进搬出循环。哪一问卡住了，就翻回上面相应的段落再看一遍，五个问题对应的正是五个小节，一节一节地对回去。

::: tip 三层验证
- 🖥 电脑：咱们在开发电脑上做纯逻辑验证，本章五样工具全部在这一层练熟，能在电脑上跑的每段都真编真跑，给 ARM 编的例子真编加反汇编。
- 🔬 模拟器：咱们在 micro-forge 仿真里验证，本章用不上，等咱们看指令一条条在 Cortex-M3 上走的时候再进场。
- 🔌 真板：咱们在 Blue Pill 实际硬件上验证，本章一次不碰板子，算出来的 0x40011010 要真写进去，等后面的章节兑现。
:::

---

[环境搭建](../1_env_setup/) 那一章把工具链、烧录和调试都备齐了，这一章咱们在电脑上把 C 语言的硬件侧面练熟：定宽类型、位操作、结构体指针、volatile、函数指针，写寄存器要用的五样工具每样都真跑过了。下一篇咱们把黄金模板跑起来，把工程的结构逐个文件认过去，烧进 Blue Pill 的芯片里，点亮第一盏会呼吸的灯，今天备下的工具会一件件派上用场。至于 0x40011010 真正写进去、4GB 内存映射的大图，咱们内存映射那一章见。
